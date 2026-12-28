# Team logos

Drop one logo per team in this folder, named after the team:

    mercedes   ferrari   red-bull   mclaren   racing-bulls   alpine
    haas       audi      williams   aston-martin   cadillac

as `.svg` (best), `.png` or `.webp`, for example `red-bull.svg`. A square-ish,
transparent-background version reads best; it is shown at about 28 px.

Then rebuild:

    python3 generate_drivers.py

A logo appears on that team's driver pages and on the drivers list. Until a
file is here the page shows the team-colour diamond, so nothing breaks.

Use each team's own media or press-kit file, only to identify the team (no
merch, no use in the Annual). The pages carry a line saying the site is
independent and not associated with F1, the FIA or any team.
