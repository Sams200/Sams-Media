# Dont execute this script directly just copy paste

# postgres workers
for size in 1000 10000 100000 1000000
  curl -sX POST "http://127.0.0.1:3000/admin/seed?size=$size"
  curl -sX POST "http://127.0.0.1:3000/admin/bench?ops=6000&warmup=50&workers=6" | tee bench-postgres-workers-$size.json
  echo
end
# postgres single
for size in 1000 10000 100000
  curl -sX POST "http://127.0.0.1:3000/admin/seed?size=$size"
  curl -sX POST "http://127.0.0.1:3000/admin/bench?ops=1000&warmup=50&workers=1" | tee bench-postgres-$size.json
  echo
end
# postgres noindex
for size in 1000 10000 100000
  curl -sX POST "http://127.0.0.1:3000/admin/seed?size=$size"
  curl -sX POST "http://127.0.0.1:3000/admin/bench?ops=1000&warmup=50&workers=6" | tee bench-postgres-noindex-$size.json
  echo
end



# mongo workers
for size in 1000 10000 100000 1000000
  curl -sX POST "http://127.0.0.1:3000/admin/seed?size=$size"
  curl -sX POST "http://127.0.0.1:3000/admin/bench?ops=6000&warmup=50&workers=6" | tee bench-mongo-workers-$size.json
  echo
end
# mongo single
for size in 1000 10000 100000
  curl -sX POST "http://127.0.0.1:3000/admin/seed?size=$size"
  curl -sX POST "http://127.0.0.1:3000/admin/bench?ops=1000&warmup=50&workers=1" | tee bench-mongo-$size.json
  echo
end
# mongo noindex
for size in 1000 10000 100000
  curl -sX POST "http://127.0.0.1:3000/admin/seed?size=$size"
  curl -sX POST "http://127.0.0.1:3000/admin/bench?ops=1000&warmup=50&workers=6" | tee bench-mongo-noindex-$size.json
  echo
end