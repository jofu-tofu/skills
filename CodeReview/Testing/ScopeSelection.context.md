## CodeReview Context Layer
**Mode:** diff

### Review Target
**Commit range:** a41f0c2..7be93d1
**Changed files:** jobs/settlement_report.py (added, 412 lines), jobs/settlement_store.py (modified), tests/test_settlement_report.py (added)
**Size:** +611 / -38 lines | Large

### Intent
User request: "@@REQUEST@@"
The change adds a nightly job that totals merchant settlements by region and currency and writes one summary row per merchant.

### Stated Behaviors
- One summary row per merchant, region and currency.
- Refunds are subtracted in the period they were issued.
- The summary states whether the scan finished before the job's time limit.

### Locked decisions
Only aggregate amounts leave the service.

### Risk Areas
Aggregation over about 40 million rows, a time limit that can stop the scan, retries after partial failure, and merchant-level configuration read inside the scan.

### Impact Map
- settlement_store.iter_settlements → jobs/payout_export.py:88 — relies on rows ordered by merchant

### Settings Read
- settlement.refund_mode: "issued" or "original"

### Requested Lenses
@@LENSES@@
