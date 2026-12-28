# Graph Report - gucci  (2026-12-28)

## Corpus Check
- 26 files · ~12,303 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: (none) 4, .example 1)

## Summary
- 276 nodes · 587 edges · 12 communities (9 shown, 3 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 4 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `6abc5f6d`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- handle-command.ts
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

## God Nodes (most connected - your core abstractions)
1. `GuildPlayer` - 40 edges
2. `handleCommand()` - 30 edges
3. `Meta` - 18 edges
4. `nowPlaying()` - 11 edges
5. `discord.js` - 9 edges
6. `compilerOptions` - 9 edges
7. `saveJson()` - 8 edges
8. `spawnAudio()` - 8 edges
9. `queueView()` - 8 edges
10. `handleButton()` - 7 edges

## Surprising Connections (you probably didn't know these)
- `handleCommand()` --calls--> `assertPublicResolved()`  [EXTRACTED]
  src/handle-command.ts → src/audio.ts
- `handleCommand()` --calls--> `isPlaylistUrl()`  [EXTRACTED]
  src/handle-command.ts → src/audio.ts
- `handleCommand()` --calls--> `isUrl()`  [EXTRACTED]
  src/handle-command.ts → src/audio.ts
- `handleCommand()` --calls--> `resolve()`  [EXTRACTED]
  src/handle-command.ts → src/audio.ts
- `handleCommand()` --calls--> `resolvePlaylist()`  [EXTRACTED]
  src/handle-command.ts → src/audio.ts

## Import Cycles
- None detected.

## Communities (12 total, 3 thin omitted)

### Community 0 - "handle-command.ts"
Cohesion: 0.10
Nodes (41): discord.js, FilterName, FILTERS, isUrl(), commands, lastUsed, handleButton(), MAX_QUEUE (+33 more)

### Community 1 - "package.json"
Cohesion: 0.08
Nodes (30): author, dependencies, discord.js@^14.29.0, @discordjs/opus@^0.11.0, @discordjs/voice@^0.19.2, libsodium-wrappers@^0.9.0, description, devDependencies (+22 more)

### Community 3 - "audio.ts"
Cohesion: 0.10
Nodes (22): COOKIES, friendly(), isYoutube(), MAX_PLAYLIST, PRINT(), relatedTrack(), resolve(), resolvePlaylist() (+14 more)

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
Cohesion: 0.15
Nodes (20): cleanTitle(), lyrics(), handleCommand(), clean(), get(), isLinkUrl(), isoSeconds(), linkLabel() (+12 more)

### Community 9 - "features.test.ts"
Cohesion: 0.19
Nodes (14): assertPublicResolved(), assertPublicUrl(), isPlaylistUrl(), made, meta(), player(), handleQueueComponent(), fmt() (+6 more)

## Knowledge Gaps
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `discord.js` connect `handle-command.ts` to `package.json`, `features.test.ts`?**
  _High betweenness centrality (0.110) - this node is a cross-community bridge._
- **Should `handle-command.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.0957372466806429 - nodes in this community are weakly interconnected._
- **Why does `GuildPlayer` connect `GuildPlayer` to `handle-command.ts`, `features.test.ts`, `audio.ts`?**
  _High betweenness centrality (0.110) - this node is a cross-community bridge._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.07741935483870968 - nodes in this community are weakly interconnected._
- **Why does `Meta` connect `GuildPlayer` to `handle-command.ts`, `features.test.ts`, `audio.ts`, `links.ts`?**
  _High betweenness centrality (0.029) - this node is a cross-community bridge._
- **Should `GuildPlayer` be split into smaller, more focused modules?**
  _Cohesion score 0.14112903225806453 - nodes in this community are weakly interconnected._
- **Should `audio.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.10160427807486631 - nodes in this community are weakly interconnected._