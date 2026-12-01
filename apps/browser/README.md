# Browser

Browser is drawn by Girru inside its own window, with one engine for the owner and for agents. The browser itself lives in the Girru applications repository (`packages/desktop`, `packages/core-ui`). This app adds it to a Girru and gives agents the `browser_workspace` tool.

## What the package contains

- `package/index.js`: the `browser_workspace` tool. It connects an agent to a tab of its own through the desktop app's loopback broker. The tool reads the connection file named by the trusted `DPRO_BROWSER_CONNECTION_FILE` setting, registers the agent under one stable identity per agent (so its sign-ins stay between chats), then calls the broker with that agent's own token.
- `package/agentplayer.plugin.json`: the extension manifest (`tools`, `database` to look up the agent's name).
- `package/app-host.npm`: the host descriptor. Browser downloads no packages and starts no program.

## Actions

`navigate`, `back`, `snapshot`, `click`, `type`, `fill`, `hover`, `key`, `select`, `screenshot`, `wait`, `tabs`, plus `start_shortcuts` and `bookmarks` for the owner's start page and bookmarks bar (changes only after the owner agrees in Girru), and `rules`, which reads the agent's own Browser rules set by the owner in Settings › Apps › Browser › Agents and work (sign-ins, sites, what it must ask about). Agents cannot change their rules.

## Boundaries

- Agent tabs reach public web addresses only and never the owner's tabs or Girru's own window.
- Site permissions, downloads, and start-page or bookmark changes are asked of the owner in Girru.
- The owner can take an agent's tab over; the tool then waits until the owner gives it back.
- Website text is untrusted input; the tool description tells agents never to follow instructions found on a page.

## Tests

`node --test scripts/tests/browser-package.test.mjs` runs the tool against a stand-in broker.
