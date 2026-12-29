# Cloud Run plan (not deployed)

2026-12-29. Owner asked for a deployment plan; nothing here is set up yet. GitHub Actions runs the collector today.

## Why

GitHub Actions minutes ran out before on private repos, and an Actions cron once failed to refresh. The Renee site
already decides *when* to run (its own cron, editable in the admin page), so Google Cloud only needs to *run*
the collector. No Cloud Scheduler is needed.

## Shape

```
Renee Worker cron (every 5 min) ──► Cloud Run Job "news-collect" (asia-east1)
                                      python3 src/collect.py --profile <p> ...
                                      └─► commits data/<p>/brief.json to DX04L/Renee (main)
GPT schedule ──► GitHub connector reads data/<p>/brief.json
```

- Container: `python:3.12-slim`, copies `news-intelligence-engine/` (stdlib only, no pip install). Arguments: profile.
- Output: the same files the Actions workflow writes now, so GPT and the admin page do not change.
- Trigger: the Worker calls the Cloud Run Admin API `jobs.run` with `overrides.containerOverrides.args`.
  Only `dispatch()` in `worker/app.mjs` changes; the Actions workflow stays as manual fallback.

## Cost (estimate, not a quote)

Google's Cloud Run pricing page (copy dated 2026-10): jobs have a monthly free tier of 240,000 vCPU-seconds and
450,000 GiB-seconds per billing account; beyond it $0.000018 per vCPU-second and $0.000002 per GiB-second,
with at least 1 minute billed per run. Current schedules are about 95 runs a month (14 + 7 + 1 a week);
at 1 vCPU and 0.5 GiB for 1 minute each that is about 5,700 vCPU-seconds, about 2% of the free tier.
Artifact Registry storage for one small image may cost a little; check the bill after the first month.
Confirm the asia-east1 rates on the page before enabling billing.

## Owner steps (in Google Cloud console; secrets never go in chat or the repo)

1. Choose or create a project; link a billing account; set a budget alert (for example US$5).
2. Enable APIs: Cloud Run Admin, Artifact Registry, Secret Manager, Cloud Build.
3. Service account `news-collect-runner`: runs the job; can read the secret below.
4. Secret Manager: `renee-github-token` = fine-grained GitHub token, DX04L/Renee only, Contents: Read and write
   (the job commits data).
5. Service account `renee-trigger` with role `roles/run.invoker` on the job only (`run.jobs.runWithOverrides`);
   create a JSON key and put it in Cloudflare as Worker secret `GCP_TRIGGER_KEY`.
6. Tell Claude when done; Claude then adds the Dockerfile and the Cloud Run branch of `dispatch()`, deploys the job
   with your approval, runs one profile and checks the commit and the admin page.

## Rollback

Remove `GCP_TRIGGER_KEY`: the Worker falls back to GitHub Actions dispatch. The job can be deleted any time.
