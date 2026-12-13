# AI Conversation History Manifest

This directory stores complete, unedited original AI conversation histories used during the development of the **Event Ticket Booking System**.

## Directory Structure

- `prompts/antigravity/` — Complete original Google Antigravity transcripts (`transcript_full.jsonl`) for explicitly developer-approved assessment conversation IDs.
- `prompts/chatgpt/` — Complete original ChatGPT conversation text copies manually provided by the developer.

## Privacy & Inclusion Policy

- Only explicitly developer-approved assessment conversation IDs or exact transcript paths may be collected into `prompts/antigravity/`.
- Unrelated Antigravity conversations are never inspected, selected by timestamp, or copied.
- Complete original transcripts (`transcript_full.jsonl`) are preserved in their original JSONL format without substitution by compacted transcripts, summaries, or reconstructions.
- ChatGPT conversation histories are provided as complete original text copies instead of public share links due to account privacy restrictions.

## Antigravity Conversation Manifest

> **Status:** All `9` unique developer-approved Google Antigravity transcripts (`transcript_full.jsonl`) have been copied to `prompts/antigravity/` with local home directory prefixes redacted to `/Users/[REDACTED]`.

| AI Tool | Conversation ID | Destination Filename | Relevant Assessment Phases | Original Format | Copied File Size | Lines | Complete Original Copied | Redactions Applied | Original SHA-256 | Copied SHA-256 |
|---|---|---|---|---|---|---|---|---|---|---|
| Google Antigravity | `f2922251-f0c7-4c02-9f1b-903023fe9766` | `antigravity-f2922251-f0c7-4c02-9f1b-903023fe9766-project-init.jsonl` | Project initialization and scaffolding | `JSONL` (`transcript_full.jsonl`) | `314,446` bytes (`314,959` bytes original) | `219` | Yes (complete original transcript) | Yes (`171` local home path prefixes redacted to `/Users/[REDACTED]`) | `3ddf26a5ade414f513758eed47f453bdcc46f06bef36ed9c12ed05cb79639769` | `4bc5d7210ae892a61fd82b106be09ff3951c960adaaee0bb6373aec3f4a18129` |
| Google Antigravity | `d0fd6b28-32ff-4faf-a19d-bb50b626e808` | `antigravity-d0fd6b28-32ff-4faf-a19d-bb50b626e808-phase-1-database.jsonl` | Phase 1 — Database implementation (Prisma schema & PostgreSQL) | `JSONL` (`transcript_full.jsonl`) | `206,685` bytes (`206,910` bytes original) | `134` | Yes (complete original transcript) | Yes (`75` local home path prefixes redacted to `/Users/[REDACTED]`) | `f4ac00e23527a71f3bfcbf3a504678c4e5d527713dedaa478864263817ed1fdf` | `f5bba8f379bf6a90bc5e8e5f5918d77b3beb7019bdbfec69c07fe6267efea813` |
| Google Antigravity | `3a3f5e6a-4751-4de5-81da-41140e129393` | `antigravity-3a3f5e6a-4751-4de5-81da-41140e129393-phase-2-auth.jsonl` | Phase 2 — Authentication and authorization (TDD) | `JSONL` (`transcript_full.jsonl`) | `369,009` bytes (`369,408` bytes original) | `182` | Yes (complete original transcript) | Yes (`133` local home path prefixes redacted to `/Users/[REDACTED]`) | `32fb4ba3e471d67116bec96642b238c9423cb86baa182e12d0d906ce596babfb` | `66f00e13d6ae50ed505c03163baff3bb21dc9f52efa9c3f8e27f5537ee041924` |
| Google Antigravity | `4e65da03-de65-4afa-85cb-b53fc72498d1` | `antigravity-4e65da03-de65-4afa-85cb-b53fc72498d1-phase-3-events.jsonl` | Phase 3 — Event management and search (TDD) | `JSONL` (`transcript_full.jsonl`) | `608,223` bytes (`608,931` bytes original) | `247` | Yes (complete original transcript) | Yes (`236` local home path prefixes redacted to `/Users/[REDACTED]`) | `adb794a96f45f46832387175489ef32b5ae9fb914359f596ca2c82689910efb0` | `9bb775e96d59c535d3adbc75739aea1a2e9c18f49dfd4f735a78dca8d416602f` |
| Google Antigravity | `b7653623-2993-4c99-9bb5-e04a188982a0` | `antigravity-b7653623-2993-4c99-9bb5-e04a188982a0-phase-4a-bookings.jsonl` | Phase 4A — Transactional ticket booking and admin seat addition (TDD) | `JSONL` (`transcript_full.jsonl`) | `527,678` bytes (`528,038` bytes original) | `167` | Yes (complete original transcript) | Yes (`120` local home path prefixes redacted to `/Users/[REDACTED]`) | `af1f9a9b4d4ab8cb155bba6ff9a54dad12e15e589f26feea70d0a6f35f63e3a0` | `bf984a3729e95c08f0e5d040af8ec3d56998c51c6cb68104477c448c2deb3021` |
| Google Antigravity | `180d3595-cca7-4beb-a305-00df0ff3995c` | `antigravity-180d3595-cca7-4beb-a305-00df0ff3995c-phase-5b-frontend-booking.jsonl` | Phase 5B — Event discovery, search, filtering, and ticket booking UI | `JSONL` (`transcript_full.jsonl`) | `1,059,765` bytes (`1,060,575` bytes original) | `291` | Yes (complete original transcript) | Yes (`270` local home path prefixes redacted to `/Users/[REDACTED]`) | `c7f35c450a18642cf9908f721f330562e763d8015b8b902673c35ee43b39917e` | `8f51c03d72cb14007cdd1719c2fccc9e915199a6c0436fa49d3837b582b77102` |
| Google Antigravity | `0c0c352d-bc11-4d1c-849a-8986bf32bf4a` | `antigravity-0c0c352d-bc11-4d1c-849a-8986bf32bf4a-phase-5c-my-bookings.jsonl` | Phase 5C — My Bookings and booking cancellation UI | `JSONL` (`transcript_full.jsonl`) | `1,043,963` bytes (`1,044,617` bytes original) | `235` | Yes (complete original transcript) | Yes (`218` local home path prefixes redacted to `/Users/[REDACTED]`) | `b0b60bc1025cb2d882364b82ff65de4dc864a01f11c592188e7ca39e874abf46` | `5e016115d1962f6f311b97da5b3db078804a6433124866e71db7788c6a666ee0` |
| Google Antigravity | `580fa754-4fd9-47f8-9406-85d1e5a1d107` | `antigravity-580fa754-4fd9-47f8-9406-85d1e5a1d107-phase-5d-admin-events.jsonl` | Phase 5D — Administrator event management UI | `JSONL` (`transcript_full.jsonl`) | `1,398,118` bytes (`1,399,120` bytes original) | `336` | Yes (complete original transcript) | Yes (`334` local home path prefixes redacted to `/Users/[REDACTED]`) | `d395c152104e7be3eecd9804a4d2591c5df167257b14d2f72a8f18965a035aa0` | `e08927c48f51702d269f2c12f865a2336156a2e9bcf4de3b529366c1ebe363fa` |
| Google Antigravity | `7817f2f2-c840-4013-a011-681358f58346` | `antigravity-7817f2f2-c840-4013-a011-681358f58346-submission-prep.jsonl` | Final UI search-bar fix, final submission documentation, and transcript collection | `JSONL` (`transcript_full.jsonl`) | `357,114` bytes (`357,378` bytes original) | `134` | Yes (complete original transcript) | Yes (`88` local home path prefixes redacted to `/Users/[REDACTED]`) | `e4166b5dcf3612dfa21aada61ced2f04bbec784b51039160190d1658c94ea72c` | `e214318612dea0c9f6b91271c1e5145dcd247579164b45527f572c310b34abaa` |

## ChatGPT Conversation Copies

> **Status:** Complete original ChatGPT conversation copy provided by the developer in `prompts/chatgpt/`.

| Filename | Scope / Topics Covered | Format | File Size | Lines | SHA-256 | Status |
|---|---|---|---|---|---|---|
| `chatgpt-prompts.md` | Architecture planning, database/API design, phase specifications, implementation review, and submission planning | Markdown / Text | `665,836` bytes | `17,930` | `0c38ca61b420490699fb5fd064facb31d461ed30faf3844ed607ec80dc61c3ba` | Archived |
