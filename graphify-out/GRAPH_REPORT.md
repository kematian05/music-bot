# Graph Report - gucci  (2026-12-28)

## Corpus Check
- 23 files · ~12,118 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: (none) 4, .example 1)

## Summary
- 271 nodes · 530 edges · 13 communities (11 shown, 2 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 16 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `9a556776`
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
- links.ts
- features.test.ts
- AGENTS.md
- GEMINI.md
- store.ts

## God Nodes (most connected - your core abstractions)
1. `GuildPlayer` - 40 edges
2. `handleCommand()` - 32 edges
3. `Meta` - 18 edges
4. `handleButton()` - 12 edges
5. `handleQueueComponent()` - 9 edges
6. `nowPlaying()` - 9 edges
7. `compilerOptions` - 9 edges
8. `spawnAudio()` - 8 edges
9. `bot` - 7 edges
10. `ytdlp()` - 7 edges

## Surprising Connections (you probably didn't know these)
- `Snapshot` --references--> `Meta`  [EXTRACTED]
  src/player.ts → src/audio.ts
- `handleCommand()` --calls--> `resolve()`  [EXTRACTED]
  src/index.ts → src/audio.ts
- `handleCommand()` --calls--> `resolvePlaylist()`  [EXTRACTED]
  src/index.ts → src/audio.ts
- `handleCommand()` --calls--> `search()`  [EXTRACTED]
  src/index.ts → src/audio.ts
- `GuildPlayer` --references--> `FilterName`  [EXTRACTED]
  src/player.ts → src/audio.ts

## Import Cycles
- None detected.

## Communities (13 total, 2 thin omitted)

### Community 0 - "index.ts"
Cohesion: 0.08
Nodes (33): discord.js, FilterName, FILTERS, MAX_PLAYLIST, suggestions(), commands, metrics, startHealthServer() (+25 more)

### Community 1 - "package.json"
Cohesion: 0.08
Nodes (30): author, dependencies, discord.js@^14.29.0, @discordjs/opus@^0.11.0, @discordjs/voice@^0.19.2, libsodium-wrappers@^0.9.0, description, devDependencies (+22 more)

### Community 2 - "GuildPlayer"
Cohesion: 0.13
Nodes (6): Meta, spawnAudio(), handleButton(), restoreSessions(), voteSkip(), GuildPlayer

### Community 3 - "audio.ts"
Cohesion: 0.16
Nodes (17): COOKIES, friendly(), isYoutube(), PRINT(), relatedTrack(), resolve(), resolvePlaylist(), run (+9 more)

### Community 4 - "steps"
Cohesion: 0.07
Nodes (28): runs-on, steps, concurrency, cancel-in-progress, group, needs, runs-on, steps (+20 more)

### Community 5 - "bot"
Cohesion: 0.15
Nodes (12): build, env_file, environment, init, restart, volumes, DATA_DIR, XDG_CACHE_HOME (+4 more)

### Community 6 - "musicbot"
Cohesion: 0.08
Nodes (24): runs-on, steps, jobs, check, name, on, pull_request, permissions (+16 more)

### Community 7 - "compilerOptions"
Cohesion: 0.18
Nodes (10): compilerOptions, esModuleInterop, module, moduleResolution, outDir, rootDir, skipLibCheck, strict (+2 more)

### Community 8 - "links.ts"
Cohesion: 0.20
Nodes (14): clean(), get(), isoSeconds(), linkLabel(), readApple(), readDeezer(), readLink(), clean() (+6 more)

### Community 9 - "features.test.ts"
Cohesion: 0.12
Nodes (24): assertPublicResolved(), assertPublicUrl(), cleanTitle(), isPlaylistUrl(), isUrl(), lyrics(), made, meta() (+16 more)

### Community 12 - "store.ts"
Cohesion: 0.29
Nodes (3): saveSessions(), loadJson(), saveJson()

## Knowledge Gaps
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `discord.js` connect `index.ts` to `package.json`, `features.test.ts`?**
  _High betweenness centrality (0.109) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `handleCommand()` (e.g. with `.add()` and `.seek()`) actually correct?**
  _`handleCommand()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **Should `index.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07549361207897794 - nodes in this community are weakly interconnected._
- **Why does `GuildPlayer` connect `GuildPlayer` to `index.ts`, `features.test.ts`, `store.ts`?**
  _High betweenness centrality (0.103) - this node is a cross-community bridge._
- **Are the 6 inferred relationships involving `handleButton()` (e.g. with `.destroy()` and `.previous()`) actually correct?**
  _`handleButton()` has 6 INFERRED edges - model-reasoned connections that need verification._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.07741935483870968 - nodes in this community are weakly interconnected._
- **Why does `Meta` connect `GuildPlayer` to `index.ts`, `features.test.ts`, `audio.ts`, `links.ts`?**
  _High betweenness centrality (0.023) - this node is a cross-community bridge._