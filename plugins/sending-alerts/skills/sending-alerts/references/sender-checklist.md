# Sender checklist

Tick every line before calling a sender done.

- [ ] Its own source, made by the owner; the source name in config, not guessed.
- [ ] Key and Access token from config the owner filled through the vault; never logged, never in a URL.
- [ ] Config unset: the program runs, says once that box alerts are off, keeps nothing.
- [ ] Every alert goes into a durable queue before any network call.
- [ ] The queue survives restart, deploy and reboot; holds ≥ 7 days; bounded; drops the oldest with a log line and a `warning` event saying how many.
- [ ] Ids stable per happening; `at` is the happening's time.
- [ ] `problem` / `clear` share a `key` naming the condition; every problem has a clear.
- [ ] Beats when the source has a rhythm and nothing else was sent.
- [ ] Batches ≤ 20 signals and ~48 KB.
- [ ] Delivered only on 200 with `kept`, `duplicates` or `paused` in the JSON; redirects not followed.
- [ ] 400 drops only the named signal; 413 splits or drops a single too-big signal; everything else keeps.
- [ ] `Retry-After` honoured, capped at 1 h; otherwise retried within 5 min, backing off to ≤ 30 min.
- [ ] One drainer at a time (lock or leader).
- [ ] Status output: waiting count, refusing since, last delivery.
- [ ] A documented TEST command that goes through the same queue, box only.
- [ ] Tested: TEST queued with the door blocked, delivered once after, and survived a restart while waiting.
- [ ] Recorded in the owner's alert facts.

## A minimal sketch

Language-neutral; adapt to the program's own state store and scheduler.

```
enqueue(signal):
    queue.append(signal)               # durable write; returns at once
    kick()                             # wake the drainer, don't wait for it

drain():                               # under a lock; on a timer and on kick
    if now < retry_at: return
    trim(queue, max_age=7d+, max_count=N) -> dropped
    if dropped: queue.prepend(warning("dropped N alerts from the queue"))
    while queue:
        batch = first ≤20 signals within ~48 KB
        res = POST url, {"signals": batch}, timeout=10s, no redirects,
              headers: Authorization Bearer key [+ CF-Access-Client-Id/Secret]
        if res.status == 200 and json(res).has_any("kept","duplicates","paused"):
            queue.remove(batch); backoff = 0; continue
        if res.status == 400 and it names signals[i]:
            log("refused", batch[i].id, reason); queue.remove(batch[i]); continue
        if res.status == 413:
            if len(batch) > 1: send smaller batches next; continue
            log("too big", batch[0].id); queue.remove(batch[0]); continue
        retry_at = now + (min(res.retry_after, 1h) if res.retry_after
                          else min(5m * 2^backoff, 30m)); backoff += 1
        log_once_per_state(res.status)     # never the key
        return
```
