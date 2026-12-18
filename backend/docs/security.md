# Security boundaries

## Credentials

Provider credentials are encrypted with AES-256-GCM at rest and bound to
the owning account and connection. Use a unique 32-byte vault key supplied
through the server environment. Keep the vault key and database backups
separate. For local SQLite use the restricted database and vault file
permissions. Credentials are only entered when creating or replacing a
connection. Docker private keys can be selected as local files, and values
are cleared from credential fields after submission. No client API response
includes the stored credential ciphertext or plaintext.

## Diagnostics and external models

The backend runs diagnostic rules against raw logs in memory. Only derived
signals and environment variable names and statuses are returned or saved.
Unknown raw log lines and Kubernetes event message text are withheld.
Request-scoped secret filtering masks known credential strings and common
encoded forms in responses, chat history, traces and model inputs. The
assistant requires an explicit model request. No redaction system can reliably
recognize every unknown secret in manually entered text or identifiers.
Do not enter passwords or keys in chat. Existing historical database records
are not rewritten by the upgrade. Previous backups and existing credentials
may need separate review and rotation if exposure is suspected.

## Deployment

- Publish Relay through HTTPS using an exact PUBLIC_ORIGIN. Keep the backend
  listener behind the trusted reverse proxy. Do not expose the local
  development server directly to an untrusted network.
- Limit Docker and Kubernetes endpoint origins and outbound network routes.
  TLS certificate verification is mandatory. The Docker client certificate
  can grant broad host access, so prefer limited proxies and read-only
  provider roles. Use short-lived, scoped cloud credentials where supported.
- Keep application secrets out of Git, image layers, and frontend environment
  variables. Use a secret manager in production. Existing leaked credentials
  must be revoked at the provider, even after removal from Relay.
- The bundled Compose setup requires database authentication and uses a dedicated read/write application account. Enable database TLS for production. The Compose configuration is a loopback-only development setup.
  Keep the database isolated from untrusted clients.
- Run backend tests and dependency audits for both packages before releases.
  The repository does not constitute a complete independent penetration test.

## Updating an existing local Compose database

MongoDB image initialization runs only on a fresh data directory. Never delete
the named volume to enable authentication. Back up the existing database and
vault key before an upgrade. If the existing volume already has users, use
the existing administrator account to create a dedicated `relay-app` user
with the `readWrite` role on `relay`, then set its password in the local
Compose environment. For a volume that has no users, use MongoDB's supported
localhost bootstrap procedure inside the database container to create the
first administrator, then create the application account. Keep the backend
stopped during this migration. Verify access before starting Relay. Do not
rotate VAULT_KEY unless you have a separate credential re-encryption plan.

## API protection and recovery

See [rate limiting](rate-limiting.md) for bounded request quotas and the
trusted-proxy configuration. Production multi-replica deployments require
an additional shared rate-limit store or trusted gateway.

See [database backup and recovery](database-backup.md) for the separate
backup encryption key, retention, maintenance backup and isolated restoration
workflow. Keep both keys in secure storage, separate from off-host backups.
