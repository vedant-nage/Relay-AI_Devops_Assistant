# Pre-publication security checklist

Keep Relay private until the complete audit and credential rotation are verified.
A clean working tree does not establish clean Git history.

1. Use a trusted, authenticated Git client to create a fresh mirror in a private
   directory. Never publish or upload the mirror as an archive.
2. Compare remotely advertised branch and tag refs with the mirror, then run
   the read-only scanner from a separate trusted working checkout (Node 24):

   ```sh
   git clone --mirror https://github.com/vedant-nage/Relay-AI_Devops_Assistant.git relay-private-audit.git
   git -C relay-private-audit.git ls-remote --heads --tags origin
   git -C relay-private-audit.git for-each-ref refs/heads refs/tags
   node /path/to/relay/scripts/ci/scan-history.cjs relay-private-audit.git
   ```

   The scanner reports commit IDs, paths and rule labels only. It examines
   locally reachable histories and uses the same narrow patterns as the
   tracked-file scan. It is not a comprehensive secret detector: binary file
   contents, large blobs, submodules, external LFS objects, unreachable server
   objects, nested tags and non-Git surfaces may require additional inspection.
   Use a dedicated secret scanner with redaction and review flagged files in
   a trusted environment. A missing or shallow history is not a passing audit.
3. Review GitHub secret-scanning alerts, Actions artifacts/logs, PRs, issues,
   releases and forks where applicable. Treat credentials present in historical
   environment files as compromised until their providers confirm revocation
   or rotation. Check AI provider tokens, AWS access and session keys, GitHub
   tokens, database credentials, SMTP credentials, invite codes, Qdrant keys,
   vault keys and backup keys **if exposed**. Do not rotate encryption keys
   blindly: securely migrate encrypted data and retain recovery access first.
4. If confirmed sensitive material needs a history rewrite, coordinate with
   collaborators, make a secure private backup and obtain explicit approval
   before rewriting or force-pushing. Rotation is still necessary for secrets;
   a rewritten history does not revoke them. Recheck every affected ref and
   coordinate with GitHub Support if cached commit or PR references persist.
5. Enable appropriate secret scanning and push protection when available, keep
   actual credentials out of source, and publish only after sign-off.

See [GitHub's sensitive data removal guidance](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).
