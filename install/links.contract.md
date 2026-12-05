### Developer checkout links (C25c)

`--link` installs a directory symlink on Linux/macOS or a directory junction on Windows to the source skill folder.
The source remains a developer checkout, and reports use `mode: link` even at an exact tag.
All selected destinations for each skill are checked before that skill's mutation.
A destination folder whose copy-mode ownership record (any installer release, including the v0.3.0 records with or without a pinned runtime) still matches every recorded file hash is this installer's own copy, and `--link` plans `migrate-copy` for it without a decision.
Any other occupied folder, including a copy edited after installation or a foreign folder left under an old record, blocks with `unowned-collision`, its path and a `--replace '<host>:<destination>:<tree-hash>'` decision bound to the folder's entire contents.
Dry run reports every collision across the selected skills together with every planned change.
An occupied link or file the installer does not own blocks with its path and is never replaced; move it aside to proceed.
Migration prepares the owned link stage first, records the planned contents hash in the journal, moves the whole folder into a new `.bstack-backup-*` sibling and then renames the link into place.
The backup, including unrecorded content and any old runtime, is retained and reported, and the link ownership record replaces the copy record.
A crash before the move leaves the copy, and a crash after activation leaves the link; between the two renames the destination is briefly absent with the copy already in the backup, and rerunning the command completes the link from the journal.
A destination whose contents changed after planning blocks instead of moving.
External ownership records identify the absolute source and destination, source directory identity, source hashes and version, and link device, inode, creation time and literal target.
Verification checks the directory entry without following it, then checks source resolution before an install or update.
An identical target reached through a replacement link does not transfer ownership.

Preview creates no directories, dependencies or records.
It lists `source-runtime-install` when the source needs its pin, before the planned link action.
Runtime preparation uses the existing child runner and Windows npm adapter in a stage beside the source skill, then moves the verified runtime into an absent source `node_modules` before activating the link.
Keeping runtime preparation beside its activation path supports a source and destination on different filesystems.
Recorded runtime-stage paths are excluded from source dirtiness, including retained failed-stage content.
A failed stage and its captured runtime result remain available; a retry prepares a fresh stage without erasing failed-stage content.
An occupied source runtime differing from the pin blocks and must be prepared explicitly by the developer.
The installer preserves every existing source runtime and never removes runtime data through a link.
Prepared runtime identity and authored hashes are verified before activation.
Successful preparation removes unchanged staged authored files and empty directories, retaining unrelated stage content.

A repeated link installation verifies the same source, owned entry and pinned runtime with no source changes.
Updating source files is a separate developer action; rerunning `--link` records the current checkout as `linked-checkout-update` without copying or replacing authored files.
An install/update without `--link` against existing link ownership blocks with `link-mode-required`.
`--uninstall` can identify link ownership without repeating `--link` and unlinks only that entry.
It removes the external ownership and journal records and retains the entire target, including edited files, unrelated content and runtime.
Removal does not validate the target manifest or authored package, while the installer still needs its own shared helpers to execute.
Copy file replacement and runtime adoption decisions do not apply to links.

The shared durable recovery writer records link operations before mutation.
Prepared links have a recorded identity before rename, so a retry can recognise activation even when the journal save was interrupted.
Recovery rejects changed source bytes during installation and changed link identity or target during every lifecycle operation.
Removal can resume after unlink without touching the target.
Multiple hosts complete sequentially, preserving earlier completed ownership if a later host fails.
Process interruption tests do not establish power-loss recovery.
`npm test -- --task C25c` includes the copy and link lifecycle suites in disposable homes/projects with local fake runtimes.
Real Linux lifecycle execution and the Node 24/26 records satisfy the owner-amended platform scope for AC-74.
No Windows/macOS run is claimed or required under that amendment.
