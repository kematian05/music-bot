# Graph Report - gucci  (2026-12-28)

## Corpus Check
- Corpus is ~7,715 words - fits in a single context window. You may not need a graph.

## Summary
- 200 nodes · 370 edges · 10 communities
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 11 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Community 0
- Community 1
- Community 2
- Community 3
- Community 4
- Community 5
- Community 6
- Community 7
- Community 8
- Community 9

## God Nodes (most connected - your core abstractions)
1. `GuildPlayer` - 35 edges
2. `handleCommand()` - 27 edges
3. `Meta` - 13 edges
4. `compilerOptions` - 9 edges
5. `spawnAudio()` - 8 edges
6. `bot` - 7 edges
7. `ytdlp()` - 7 edges
8. `resolve()` - 7 edges
9. `resolvePlaylist()` - 7 edges
10. `search()` - 7 edges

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

## Communities (10 total, 0 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.08
Nodes (35): assertPublicUrl(), isPlaylistUrl(), isUrl(), startHealthServer(), addedEmbed(), checkDj(), client, commands (+27 more)

### Community 1 - "Community 1"
Cohesion: 0.09
Nodes (28): author, dependencies, discord.js@^14.29.0, @discordjs/opus@^0.11.0, @discordjs/voice@^0.19.2, libsodium-wrappers@^0.9.0, description, devDependencies (+20 more)

### Community 2 - "Community 2"
Cohesion: 0.18
Nodes (3): Meta, spawnAudio(), GuildPlayer

### Community 3 - "Community 3"
Cohesion: 0.15
Nodes (20): cleanTitle(), COOKIES, friendly(), isYoutube(), lyrics(), MAX_PLAYLIST, PRINT(), relatedTrack() (+12 more)

### Community 4 - "Community 4"
Cohesion: 0.12
Nodes (18): runs-on, steps, needs, runs-on, steps, HOST_KEY, SSH_KEY, TARGET (+10 more)

### Community 5 - "Community 5"
Cohesion: 0.15
Nodes (12): build, env_file, environment, init, restart, volumes, DATA_DIR, XDG_CACHE_HOME (+4 more)

### Community 6 - "Community 6"
Cohesion: 0.18
Nodes (10): concurrency, cancel-in-progress, group, name, on, push, workflow_dispatch, permissions (+2 more)

### Community 7 - "Community 7"
Cohesion: 0.18
Nodes (10): compilerOptions, esModuleInterop, module, moduleResolution, outDir, rootDir, skipLibCheck, strict (+2 more)

### Community 8 - "Community 8"
Cohesion: 0.24
Nodes (6): FilterName, FILTERS, MAX_QUEUE, Snapshot, scheduleYtDlpUpdates(), updateYtDlp()

### Community 9 - "Community 9"
Cohesion: 0.22
Nodes (4): restoreSessions(), saveSessions(), loadJson(), saveJson()

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `GuildPlayer` connect `Community 2` to `Community 0`, `Community 8`, `Community 9`?**
  _High betweenness centrality (0.137) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `handleCommand()` (e.g. with `.add()` and `.seek()`) actually correct?**
  _`handleCommand()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.0786308973172988 - nodes in this community are weakly interconnected._
- **Why does `discord.js` connect `Community 1` to `Community 0`, `Community 8`?**
  _High betweenness centrality (0.134) - this node is a cross-community bridge._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.08620689655172414 - nodes in this community are weakly interconnected._
- **Should `Community 3` be split into smaller, more focused modules?**
  _Cohesion score 0.14666666666666667 - nodes in this community are weakly interconnected._
- **Should `Community 4` be split into smaller, more focused modules?**
  _Cohesion score 0.12418300653594772 - nodes in this community are weakly interconnected._