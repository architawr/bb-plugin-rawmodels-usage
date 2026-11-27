# RawModels Usage for BB

Shows your [RawModels](https://www.rawmodels.ai) subscription allowance in BB's provider usage card, next to Codex and Claude Code limits: the rolling 5-hour window and the monthly output-token allowance, with reset times.

It reuses the login that the [pi](https://pi.dev) coding agent already has after `/login rawmodels`, so there is nothing to configure.

## Requirements

- pi with the RawModels package on the machine that runs your threads:

  ```sh
  npm i -g @earendil-works/pi-coding-agent
  pi install npm:@rawmodels/pi
  pi            # then /login rawmodels and approve the code
  ```

- Alternatively, `RAWMODELS_API_KEY` set in that machine's environment.

## Install

```sh
bb plugin install https://github.com/architawr/bb-plugin-rawmodels-usage.git --yes
```

Open the usage card in the sidebar footer. Every connected machine with a RawModels login gets a **RawModels** account under the Pi tab.

## How it works

- A host entry runs on each machine. It reads the `rawmodels` credential from pi's `auth.json` (`~/.pi/agent`, or `$PI_CODING_AGENT_DIR`), falling back to `RAWMODELS_API_KEY`, and calls `GET https://www.rawmodels.ai/v1/subscription`.
- The key never leaves the machine. Only the parsed limits reach the BB server.
- Measurements are cached for one minute; a manual refresh in the card fetches again.
- The usage contract is `provider-usage.v1.listResources` / `provider-usage.v1.getResource`.

The subscription is an account-wide token pool, so new RawModels models need no plugin change. Credit-billed models are not part of the subscription and are not shown.

## Diagnostics

```sh
echo '{"hostId":"<host-id>"}' > /tmp/raw.json
bb plugin rpc call rawmodels-usage rawmodels-usage.v1.raw --input-file /tmp/raw.json
```

returns the raw `/v1/subscription` body seen from one machine (never the key). `bb machine list` shows host IDs.

## Development

```sh
npm install
npm run typecheck
npm test
bb plugin build
```

## License

MIT
