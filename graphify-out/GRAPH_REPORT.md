# Graph Report - gucci  (2026-12-28)

## Corpus Check
- 21 files · ~11,652 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: (none) 4, .example 1)

## Summary
- 246 nodes · 491 edges · 12 communities (10 shown, 2 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 16 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `4a58bfa5`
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
- spotify.ts
- features.test.ts
- AGENTS.md
- GEMINI.md

## God Nodes (most connected - your core abstractions)
1. `GuildPlayer` - 40 edges
2. `handleCommand()` - 32 edges
3. `Meta` - 18 edges
4. `handleButton()` - 12 edges
5. `handleQueueComponent()` - 9 edges
6. `nowPlaying()` - 9 edges
7. `compilerOptions` - 9 edges
8. `spawnAudio()` - 8 edges
9. `queueView()` - 7 edges
10. `musicbot` - 7 edges

## Surprising Connections (you probably didn't know these)
- `player()` --calls--> `GuildPlayer`  [EXTRACTED]
  src/features.test.ts → src/player.ts
- `countPlayed()` --calls--> `countPlayed()`  [EXTRACTED]
  src/index.ts → src/social.ts
- `voteSkip()` --calls--> `castVote()`  [EXTRACTED]
  src/index.ts → src/social.ts
- `handleCommand()` --calls--> `resolve()`  [EXTRACTED]
  src/index.ts → src/audio.ts
- `handleCommand()` --calls--> `resolvePlaylist()`  [EXTRACTED]
  src/index.ts → src/audio.ts

## Import Cycles
- None detected.

## Communities (12 total, 2 thin omitted)

### Community 0 - "index.ts"
Cohesion: 0.06
Nodes (45): assertPublicUrl(), cleanTitle(), isPlaylistUrl(), isUrl(), lyrics(), startHealthServer(), addedEmbed(), client (+37 more)

### Community 1 - "package.json"
Cohesion: 0.09
Nodes (28): author, dependencies, discord.js@^14.29.0, @discordjs/opus@^0.11.0, @discordjs/voice@^0.19.2, libsodium-wrappers@^0.9.0, description, devDependencies (+20 more)

### Community 2 - "GuildPlayer"
Cohesion: 0.14
Nodes (5): Meta, spawnAudio(), handleButton(), voteSkip(), GuildPlayer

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

### Community 8 - "spotify.ts"
Cohesion: 0.24
Nodes (6): FilterName, FILTERS, MAX_QUEUE, Snapshot, scheduleYtDlpUpdates(), updateYtDlp()

### Community 9 - "features.test.ts"
Cohesion: 0.16
Nodes (18): made, meta(), player(), checkDj(), handleQueueComponent(), startPanel(), track(), addFavorite() (+10 more)

## Knowledge Gaps
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `GuildPlayer` connect `GuildPlayer` to `index.ts`, `features.test.ts`, `spotify.ts`?**
  _High betweenness centrality (0.120) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `handleCommand()` (e.g. with `.add()` and `.seek()`) actually correct?**
  _`handleCommand()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **Should `index.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.061367621274108705 - nodes in this community are weakly interconnected._
- **Why does `discord.js` connect `package.json` to `index.ts`, `spotify.ts`, `features.test.ts`?**
  _High betweenness centrality (0.114) - this node is a cross-community bridge._
- **Are the 6 inferred relationships involving `handleButton()` (e.g. with `.destroy()` and `.previous()`) actually correct?**
  _`handleButton()` has 6 INFERRED edges - model-reasoned connections that need verification._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.08620689655172414 - nodes in this community are weakly interconnected._
- **Why does `Meta` connect `GuildPlayer` to `index.ts`, `features.test.ts`, `audio.ts`, `spotify.ts`?**
  _High betweenness centrality (0.027) - this node is a cross-community bridge._