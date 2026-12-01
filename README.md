# CS 1 Notes

Notes for an introductory computer science course, built with [Docsify](https://docsify.js.org). Code examples run in the browser through a self-hosted [Codapi](https://codapi.org) server at `https://codapi.lunaghs.dev`.

## Run locally

```sh
npm install
npm run docs
```

Then open the URL it prints (port 3000 by default, or a free port if 3000 is taken).

### Run code on a local Codapi server

To run the examples without the hosted server, start a local Codapi in Docker along with the site:

```sh
npm run debug
```

This builds and starts the containers in `compose.yaml`, waits until Codapi is ready on `http://localhost:1313`, and then serves the site. Whenever the site is opened from `localhost`, its Run buttons use the local server. Add `?codapi=remote` to the URL (before the `#`) to use the hosted server instead.

| Command | What it does |
|---|---|
| `npm run codapi` | Start or rebuild only the Codapi containers |
| `npm run codapi:stop` | Stop and remove them |
| `docker compose logs -f codapi` | Watch each run as Codapi handles it |

Sandbox settings live in `codapi/`. Run `npm run codapi` again after editing them.

- `codapi/codapi.json` sets the defaults for every run: 1 CPU, 256 MB of memory, no network, and a 10-second timeout.
- `codapi/sandboxes/gcc` and `codapi/sandboxes/cpp` hold the compile-and-run commands for C (`-std=c17`) and C++ (`-std=c++17`).
- `codapi/images/gcc/Dockerfile` builds the Alpine image that both sandboxes run in.

Codapi starts a new sandbox container for each run through the host's Docker socket. It writes the submitted code to `.codapi-tmp/`, which is ignored by git.

## Project layout

```
docs/
  index.html          Docsify config and script/style includes
  README.md           Home page
  _sidebar.md         Sidebar navigation
  assets/css/custom.css   Site styles (code colors, Codapi widgets, theme toggle)
  assets/js/theme.js      Light/dark theme toggle
  assets/js/editor.js     Live highlighting and undo/redo in editable snippets
  <topic>/<page>.md   Note pages, e.g. conditionals/if-statements.md
codapi/               Local Codapi server and sandbox configs (see above)
compose.yaml          Docker Compose setup for the local Codapi server
```

## Adding a page

1. Create a Markdown file under `docs/`, e.g. `docs/loops/for-loops.md`.
2. Link it in `docs/_sidebar.md` and in the Topics list in `docs/README.md`.

## Runnable code

Put a `<codapi-snippet>` right after a fenced code block:

````md
```c
#include <stdio.h>

int main(void) {
    puts("hi");
    return 0;
}
```
<codapi-snippet sandbox="gcc" editor="full"></codapi-snippet>
````

Sandboxes available on the server:

| Language | Code block tag | `sandbox=` |
|---|---|---|
| C | `c` | `gcc` |
| C++ | `cpp` | `cpp` |

Syntax highlighting for C and C++ is loaded in `docs/index.html`. To add another language, add its Prism component there.
