# What changed

The newest version is at the top. Its text also goes on the Releases page.

## 0.1.1

Everyone with 0.1.0 should get this one. It fixes wrong stock amounts and ways to
lose photos or backups. Your lab opens as it is, but amounts that were already
wrong stay so: count items you use in small amounts again.

- **Stock:** small uses count, such as 0.4 g, or 4 g of something kept in kg.
  Changing an item's unit converts its amount, price and reorder level, and
  recipes go on taking the right amount. An item on two lines of a recipe is
  taken for both. Prices under a cent are kept.
- **Backups:** picking a folder that holds many backups no longer clears them
  out, safety backups have their own limit, and a clock that was once wrong no
  longer stops them. A small preview never replaces a full-size photo. One lost
  photo no longer stops an export.
- **Merging a file** says first what it adds, updates and deletes, and no longer
  brings back stock uses you undid or deletes what you restored.
- **Saving:** on the desktop, a save that fails is tried again until it works.
- **Demo data** leaves your lab settings and Recently deleted alone.
- Spreadsheets and backups made to do harm can no longer freeze the app or put
  formulas in a CSV file.
- About shows the licenses of everything in the app, without internet.

## 0.1.0

The first version to download, for Linux on ordinary 64-bit computers (x86-64).
It is early software: keep backups.

- Strains, cultures, recipes, batches and their lineage, harvests, stock,
  reminders, photos and notes, kept on your own computer and working offline.
- Marking a batch contaminated shows which relatives may be at risk.
- Your own stages, batch codes, reminders and fields, in metric or imperial
  units.
- Import from and export to Excel or CSV, and automatic backups.
- It can check once a day whether a newer version is out. It asks you first.
