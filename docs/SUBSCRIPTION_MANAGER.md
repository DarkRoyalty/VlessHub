# Subscription Manager

The Android native module exposes a user-managed HTTPS text-source catalog.

## Scope

- Users add, rename, edit, synchronize, and remove source URLs.
- Sources are restricted to HTTPS URLs without embedded credentials.
- Downloads are limited to 2 MiB and accept text content or generic octet-stream responses.
- Redirects are followed manually and HTTPS is required at every hop.
- Downloaded bytes are archived unchanged. The manager does not parse records, extract profiles, probe endpoints, rank entries, or pass document contents to the VPN runtime.
- SHA-256 identifies snapshots and avoids storing duplicate content versions.
- Source metadata uses Preferences DataStore. Snapshot files are stored under the app-private files directory.
- WorkManager schedules a best-effort periodic refresh every six hours when network connectivity is available. Android may defer execution.
- A manual source refresh runs immediately through the native API; the all-sources action enqueues a one-time WorkManager job.

## Native API

- `addSubscriptionSource(name, url)`
- `listSubscriptionSources()`
- `renameSubscriptionSource(id, name)`
- `updateSubscriptionSource(id, name, url)`
- `deleteSubscriptionSource(id)`
- `syncSubscriptionSource(id)`
- `scheduleSubscriptionSync()`
- `listSubscriptionSnapshots(sourceId | null)`
- `readSubscriptionSnapshot(sourceId, fileName)`

## Storage

Catalog and snapshot metadata are persisted using Android Preferences DataStore. Snapshot content is stored in app-private storage and written through a temporary file followed by rename. Deleting a source removes its metadata and local archive.

## Limitations

- Periodic work is best effort; it is not an exact alarm.
- Only HTTPS sources are accepted.
- Documents are treated as opaque UTF-8 text and are not interpreted by this module.
- This module has no dependency on or calls into the VPN connection engine.
