# Team logos

Drop one logo per team in this folder, named after the team:

    mercedes   ferrari   red-bull   mclaren   racing-bulls   alpine
    haas       audi      williams   aston-martin   cadillac

as `.svg` (best), `.png` or `.webp`, for example `red-bull.svg`. A square-ish,
transparent-background version reads best; it is shown at about 28 px.

Then rebuild:

    python3 generate_drivers.py

A logo appears on that team's driver pages and on the drivers list. An
optional `<slug>-on-dark` file is used on the dark hero instead. Until a
file is here the page shows the team-colour diamond, so nothing breaks.

The current files (28 Dec 2026) are the logos on each team's page on
formula1.com (media.formula1.com, colour version, 128 px). Mercedes, Audi,
Aston Martin and Cadillac also have a `-on-dark` white version, used on the
dark driver hero, because their colour logo is dark. A team's own media-kit
file can replace any of them. Use only to identify the team (no merch, no
use in the Annual). The pages carry a line saying the site is
independent and not associated with F1, the FIA or any team.
