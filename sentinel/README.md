# LangBlue Sentinel

Sentinel is a private background worker for the existing LangBlue Community tables. It scans new and edited posts/comments and can enqueue the existing archive for a one-time historical scan. It has no public page, route, or user-facing bot account.

## What it does

- Watches community_posts and community_post_comments through database triggers and a private PostgreSQL outbox.
- Sends Persian or English text to a privately hosted classifier endpoint.
- Writes descriptive labels and scan metadata back to the source content.
- Supports historical backfill in bounded batches with python worker.py --backfill.
- Retries temporary classifier failures and sends exhausted jobs to the review state.

Allowed labels:
- religious_hate: hostility or dehumanization aimed at people because they are Jewish, Christian, or Muslim.
- gender_based_hostility: hostility or dehumanization aimed at women or men as groups.
- abusive_language: profanity or abusive wording, regardless of political position or target.

Political viewpoint, criticism of a government, party, public official, or policy is not a label category. A classifier must not treat disagreement or criticism as a violation. Quotation, counterspeech, journalism, historical discussion, and educational analysis should be handled as context, not automatically classified as endorsement.

## Enforcement boundary

This release is label-only. It does not block publication, delete posts/comments, suspend or lock accounts, rank users by political beliefs, or automatically punish an account because it received a number of reports. Reports remain evidence for the existing moderator review queue. A report threshold may prioritize human review, but cannot itself prove a violation. Automated labels are probabilistic and need a correction/appeal path before consequential action.

## Classifier contract

Deploy a private Persian/English classifier service and configure SENTINEL_CLASSIFIER_URL. It accepts:

    {
      "text": "content to classify",
      "language": "fa",
      "content_type": "post",
      "policy_version": "sentinel-2026-12-11-v1"
    }

It returns:

    {
      "model_version": "your-model-version",
      "needs_human_review": false,
      "labels": [
        { "category": "religious_hate", "confidence": 0.93 }
      ]
    }

Only the three allowed categories are accepted. The worker uses a conservative default flag threshold of 0.82; lower-confidence detections go to review. Evaluate the model on Persian and English examples, including reclaimed terms, quotations, negation, satire, and educational contexts, before production use.

The classifier endpoint should be hosted privately and should not retain submitted content longer than necessary. Do not send user content to an external provider unless privacy notices and provider terms have been reviewed.

## Configuration

Required:
- DATABASE_URL: private PostgreSQL connection string stored only in the worker's secret manager.
- SENTINEL_CLASSIFIER_URL: HTTPS URL for the private classifier endpoint.

Optional:
- SENTINEL_CLASSIFIER_TOKEN: bearer token for the classifier.
- SENTINEL_FLAG_THRESHOLD: numeric confidence threshold, default 0.82.

Never put DATABASE_URL, a Supabase service-role key, or classifier credentials in the website, GitHub source, or browser JavaScript.

## Run

    python -m venv .venv
    . .venv/bin/activate
    pip install -r requirements.txt
    python worker.py --backfill
    python worker.py

Apply the reviewed SQL migration before starting the worker. Historical scanning is intentionally not started by the migration itself.

## Operations

Run at least one worker process; multiple workers are supported through FOR UPDATE SKIP LOCKED. Monitor community_private.sentinel_jobs from a trusted server-side connection. Keep the classifier and database connection private. Re-scan content after a material policy/model update only through a separately reviewed operational task.

This repository change does not deploy a worker host or create production secrets. Configure and deploy the worker service before expecting live scans.
