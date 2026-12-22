# Your own skills

This folder is yours. Kit updates never touch it.

To change how a Stride skill behaves, copy its folder from `.agents/skills/` into here **under a new name** and edit the copy. Skills you write from scratch go here too.

After adding or changing a skill, run `npm run sync-skills` in `.agents/` (or ask your agent to). It mirrors this folder and `.agents/skills/` into `.claude/skills/`, and stops with an error if two skills share a name.
