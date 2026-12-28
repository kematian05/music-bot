# Graph Report - gucci  (2026-12-28)

## Corpus Check
- 18 files · ~8,773 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: (none) 4, .example 1)

## Summary
- 216 nodes · 391 edges · 12 communities (9 shown, 3 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 15 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `da87d8a8`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- index.ts
- package.json
- GuildPlayer
- audio.ts
- steps
- bot
- musicbot
- compilerOptions
- player.ts
- store.ts
- AGENTS.md
- GEMINI.md

## God Nodes (most connected - your core abstractions)
1. `GuildPlayer` - 35 edges
2. `handleCommand()` - 27 edges
3. `Meta` - 13 edges
4. `handleButton()` - 9 edges
5. `compilerOptions` - 9 edges
6. `nowPlaying()` - 8 edges
7. `spawnAudio()` - 8 edges
8. `relatedTrack()` - 7 edges
9. `resolve()` - 7 edges
10. `resolvePlaylist()` - 7 edges

## Surprising Connections (you probably didn't know these)
- `handleCommand()` --calls--> `resolve()`  [EXTRACTED]
  src/index.ts → src/audio.ts
- `handleCommand()` --calls--> `resolvePlaylist()`  [EXTRACTED]
  src/index.ts → src/audio.ts
- `handleCommand()` --calls--> `search()`  [EXTRACTED]
  src/index.ts → src/audio.ts
- `handleCommand()` --calls--> `saveJson()`  [EXTRACTED]
  src/index.ts → src/store.ts
- `handleButton()` --calls--> `nowPlaying()`  [EXTRACTED]
  src/index.ts → src/ui.ts

## Import Cycles
- None detected.

## Communities (12 total, 3 thin omitted)

### Community 0 - "index.ts"
Cohesion: 0.08
Nodes (39): assertPublicUrl(), cleanTitle(), isPlaylistUrl(), isUrl(), lyrics(), startHealthServer(), addedEmbed(), checkDj() (+31 more)

### Community 1 - "package.json"
Cohesion: 0.09
Nodes (28): author, dependencies, discord.js@^14.29.0, @discordjs/opus@^0.11.0, @discordjs/voice@^0.19.2, libsodium-wrappers@^0.9.0, description, devDependencies (+20 more)

### Community 2 - "GuildPlayer"
Cohesion: 0.16
Nodes (4): Meta, spawnAudio(), handleButton(), GuildPlayer

### Community 3 - "audio.ts"
Cohesion: 0.17
Nodes (18): COOKIES, friendly(), isYoutube(), MAX_PLAYLIST, PRINT(), relatedTrack(), resolve(), resolvePlaylist() (+10 more)

### Community 4 - "steps"
Cohesion: 0.12
Nodes (18): runs-on, steps, needs, runs-on, steps, HOST_KEY, SSH_KEY, TARGET (+10 more)

### Community 5 - "bot"
Cohesion: 0.15
Nodes (12): build, env_file, environment, init, restart, volumes, DATA_DIR, XDG_CACHE_HOME (+4 more)

### Community 6 - "musicbot"
Cohesion: 0.09
Nodes (20): concurrency, cancel-in-progress, group, name, on, push, workflow_dispatch, permissions (+12 more)

### Community 7 - "compilerOptions"
Cohesion: 0.18
Nodes (10): compilerOptions, esModuleInterop, module, moduleResolution, outDir, rootDir, skipLibCheck, strict (+2 more)

### Community 8 - "player.ts"
Cohesion: 0.24
Nodes (6): FilterName, FILTERS, MAX_QUEUE, Snapshot, scheduleYtDlpUpdates(), updateYtDlp()

## Knowledge Gaps
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `discord.js` connect `package.json` to `index.ts`, `player.ts`?**
  _High betweenness centrality (0.116) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `handleCommand()` (e.g. with `.add()` and `.seek()`) actually correct?**
  _`handleCommand()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **Should `index.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07510204081632653 - nodes in this community are weakly interconnected._
- **Why does `GuildPlayer` connect `GuildPlayer` to `index.ts`, `player.ts`, `store.ts`?**
  _High betweenness centrality (0.114) - this node is a cross-community bridge._
- **Are the 6 inferred relationships involving `handleButton()` (e.g. with `.destroy()` and `.previous()`) actually correct?**
  _`handleButton()` has 6 INFERRED edges - model-reasoned connections that need verification._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.08620689655172414 - nodes in this community are weakly interconnected._
- **Should `steps` be split into smaller, more focused modules?**
  _Cohesion score 0.12418300653594772 - nodes in this community are weakly interconnected._