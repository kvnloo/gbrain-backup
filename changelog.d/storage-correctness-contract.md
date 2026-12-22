**A storage correctness contract states what any storage engine must do, starting with four scenarios and the faults that prove each one works.**

### For contributors
- `test/storage-contract/` holds engine-neutral scenarios for hidden pages, lossless saves, stable names and durable withdrawal. They use only the public surface. No storage engine is connected yet; the scenarios run against a small in-memory model, once unbroken and once for each planted fault.
