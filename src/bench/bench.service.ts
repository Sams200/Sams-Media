import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { performance } from 'node:perf_hooks';
import { USER_PROFILE_REPOSITORY } from '../database/user-profile.repository.js';
import type { IUserProfileRepository } from '../database/user-profile.repository.js';
import { INTERESTS } from '../seed/generator.js';


export interface QueryStat {
  query: string;
  ops: number;
  minMs: number; p50Ms: number; p95Ms: number; p99Ms: number; maxMs: number;
  avgMs: number; opsPerSec: number;
}

// QueryStat plus the raw per-op measurements, used to merge distributed runs
interface QueryTrace extends QueryStat {
  totalMs: number;
  samples: number[];
}

interface ShardResponse {
  impl: string;
  rowsInDb: number;
  results: QueryTrace[];
}

// https://github.com/cprosche/mulberry32
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

@Injectable()
export class BenchService {
  constructor(
    @Inject(USER_PROFILE_REPOSITORY) private readonly repo: IUserProfileRepository,
    private readonly config: ConfigService,
  ) {}

  async run(ops = 1000, warmup = 50, workers = 1, raw = false) {
    const { traces, total } = workers > 1
      ? await this.runDistributed(ops, warmup, workers)
      : await this.measureAll(ops, warmup);

    return {
      impl: this.repo.impl,
      rowsInDb: total,
      opsPerQuery: ops,
      warmupOps: warmup,
      workers,
      // raw traces (samples + totalMs) are only exposed to the distributing parent
      results: traces.map(({ samples, totalMs, ...stat }) =>
        raw ? { ...stat, samples, totalMs } : stat),
    };
  }

  private async measureAll(ops: number, warmup: number, rngSeed = 1) {
    const total = await this.repo.count();
    if (total === 0) throw new BadRequestException('Database is empty — POST /admin/seed first');

    const sample = await this.repo.findPage(0, Math.min(1000, total));
    const rand = mulberry32(rngSeed);
    const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];

    const traces: QueryTrace[] = [];
    traces.push(await this.measure('findById', ops, warmup,
      () => this.repo.findById(pick(sample).id)));
    traces.push(await this.measure('findByUsername', ops, warmup,
      () => this.repo.findByUsername(pick(sample).username)));
    traces.push(await this.measure('findByInterest', ops, warmup,
      () => this.repo.findByInterest(pick(sample).interests[0] ?? INTERESTS[0], 20)));
    traces.push(await this.measure('findPage(randomCursor)', ops, warmup,
      () => this.repo.findPage(0, 20, pick(sample).id)));
    traces.push(await this.measure('updateBio', ops, warmup,
      () => this.repo.updateBio(pick(sample).id, 'benchmark bio update')));

    return { traces, total };
  }

  // split the workload over cluster workers via loopback HTTP (the cluster
  // primary distributes connections round-robin), then merge shard results:
  // latencies exactly from concatenated samples, throughput as ops / slowest
  // shard wall time.
  private async runDistributed(ops: number, warmup: number, workers: number) {
    const port = this.config.get<string>('PORT') ?? '3000';
    const base = Math.floor(ops / workers);
    const rem = ops % workers;

    const shards = await Promise.all(
      Array.from({ length: workers }, async (_, i) => {
        const shardOps = base + (i === workers - 1 ? rem : 0);
        const res = await fetch(
          `http://127.0.0.1:${port}/admin/bench?ops=${shardOps}&warmup=${warmup}&workers=1&raw=1`,
          { method: 'POST' },
        );
        if (!res.ok) throw new BadRequestException(`bench shard ${i} failed: HTTP ${res.status}`);
        return (await res.json()) as ShardResponse;
      }),
    );

    const traces: QueryTrace[] = shards[0].results.map((r, qi) => {
      const parts = shards.map((s) => s.results[qi]);
      const samples = parts.flatMap((p) => p.samples).sort((a, b) => a - b);
      const wallMs = Math.max(...parts.map((p) => p.totalMs));
      return this.statFor(r.query, ops, samples, wallMs);
    });

    return { traces, total: shards[0].rowsInDb };
  }

  private async measure(query: string, ops: number, warmup: number, fn: () => Promise<unknown>): Promise<QueryTrace> {
    // parallel warmup: warms caches AND pre-opens DB pool connections
    await Promise.all(Array.from({ length: warmup }, () => fn()));

    // fire every op at once: opsPerSec is true parallel throughput;
    // per-op latencies now include any queueing behind the connection pool
    const samples: number[] = Array.from({ length: ops }, () => 0);
    const t0 = performance.now();
    await Promise.all(
      samples.map(async (_, i) => {
        const s = performance.now();
        await fn();
        samples[i] = performance.now() - s;
      }),
    );
    const totalMs = performance.now() - t0;

    samples.sort((a, b) => a - b);
    return this.statFor(query, ops, samples, totalMs);
  }

  private statFor(query: string, ops: number, samples: number[], totalMs: number): QueryTrace {
    const pct = (p: number) => samples[Math.min(samples.length - 1, Math.ceil((p / 100) * samples.length) - 1)];
    const r = (n: number) => Math.round(n * 1000) / 1000;

    return {
      query, ops,
      minMs: r(samples[0]),
      p50Ms: r(pct(50)),
      p95Ms: r(pct(95)),
      p99Ms: r(pct(99)),
      maxMs: r(samples[samples.length - 1]),
      avgMs: r(samples.reduce((a, b) => a + b, 0) / samples.length),
      opsPerSec: Math.round((ops / totalMs) * 1000),
      totalMs,
      samples,
    };
  }
}
