---
name: rawmodels-usage
description: Check how much of the RawModels subscription (5-hour and monthly output tokens) is left, or diagnose why RawModels is missing from the provider usage card.
---

# RawModels usage

The RawModels Usage plugin publishes the RawModels subscription allowance as a
provider-usage source. It appears in the usage card under the Pi tab as
**RawModels**, one account per machine where pi is logged in to RawModels.

## Read usage

`bb plugin rpc call` reads its input from a JSON file:

```sh
echo '{}' > "$TMPDIR/list.json"
bb plugin rpc call rawmodels-usage provider-usage.v1.listResources --input-file "$TMPDIR/list.json"
echo '{"resourceId":"<host-id>","refresh":true}' > "$TMPDIR/get.json"
bb plugin rpc call rawmodels-usage provider-usage.v1.getResource --input-file "$TMPDIR/get.json"
```

The resource ID is the machine's host ID (`bb machine list`).

`usedPercent` includes tokens reserved by running requests. Windows: `five-hour`
(rolling 5 hours) and `monthly`.

## Missing or failing

- Not listed: the machine has no RawModels login. Run `pi`, then
  `/login rawmodels`, or set `RAWMODELS_API_KEY` for that machine.
- `expired`: the key was revoked on rawmodels.ai. Log in again in pi.
- `error`: see the message; the raw response is available with
  `rawmodels-usage.v1.raw` with `{"hostId":"<host-id>"}` in the input file
  (never contains the key).

Never read pi's `auth.json` yourself; the plugin's host entry handles the key.
