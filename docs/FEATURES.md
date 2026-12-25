# Features

What Tutti can do, by area. Parts marked **(module)** are off until an
administrator turns them on; see [MODULES.md](MODULES.md).

## Sheet music

- **Upload** — Drag and drop PDFs. Title, instrument, tuning and part number are read from ordinary file names such as `Bolero - Trompet 1.pdf`, and from the older form `Title_arranger_instrument_key_groupnumber_clef.pdf`
- **Bulk upload** — Many pieces at once from a ZIP file
- **Cloud import** — Straight from OneDrive/SharePoint or Google Drive
- **My music** — Every member sees the parts for their own instruments and orchestras
- **Annotations** — Draw, highlight, type and place musical signs on a part; stored with the account and synchronised when back online
- **Titles** — Composer, arranger, genre, duration, difficulty, publisher, links to recordings; look-up at MusicaInfo.net
- **Instrument and genre lists** — A shared standard list, plus the association's own entries
- **PDF tools** — Merge, split into parts, split A3 scans and rotate pages
- **MusicXML and JSKOS** — Import and export of open music metadata; see [MUSIC_METADATA.md](MUSIC_METADATA.md)
- **IMSLP** — Search the public-domain library
- **Audio** — Attach an MP3 to a title
- **Loans** — Lend sheet music to members or other associations, with a return date
- **Sharing between associations** — Link with a one-time code and decide per piece what to share; see [PARTNERSCHAPPEN.md](PARTNERSCHAPPEN.md)
- **Issues (module)** — Members report wrong notes or missing pages; status from open to resolved

## Rehearsals and attendance

- **Rehearsals** — Single, or generated for a period from fixed rehearsal days
- **Sign up or off** — One click, from the list or the dashboard
- **Repertoire** — Pieces per rehearsal, with the conductor's remarks
- **Reminders** — One reminder for whoever has not responded yet
- **Availability** — Per date, with a team overview
- **School holidays** — Taken into account when planning
- **Calendar** — Link with your own calendar; a public calendar and an info screen for in the hall
- **Attendance analysis (module)** — Trends per member and per section
- **Spond (module)** — Exchange rehearsals and attendance with Spond

## Concerts and planning

- **Concerts** — Date, location, programme with total duration, internal notes
- **Poster and print templates** — Posters, programmes, seat cards
- **Season planner (module)** — Plan a whole season with templates and a budget
- **Projects and tours (module)** — Participants, transport and costs
- **Rooms and resources (module)** — Reserve with an occupancy overview
- **Tasks (module)** — Assign, with priorities, checklists and templates
- **Workflows (module)** — Automatic actions on an event, on a schedule or around a date
- **Performance history (module)** — What was played when and where

## Seating and players

All **(module)**:

- **Seating, parts and occupancy** — Who sits where and which part is missing
- **Neighbour preferences** — Members say who they like to sit next to
- **Stage designer** — Layout of the stage per concert
- **External musicians and replacement requests** — Find and invite substitutes

## Ticket sales (module)

- **Public shop** — Buy without an account
- **Order page** — Payment status, order number and tickets, to be reopened later
- **Own payment account** — Mollie or Stripe, per association
- **Discount codes** — Percentage or fixed amount, with limits per code and per buyer
- **Surcharge per payment method** — Shown to the buyer before paying
- **Invoices** — Mailed after payment, with 9% VAT or without VAT and the reason
- **Refunds** — A whole order, single tickets or an amount, followed by a credit invoice
- **Scanner** — QR codes at the door, also without a connection
- **Transfers and guest list** — Pass a ticket on; manage complimentary tickets
- **Dashboard and forecast** — Sales overview, and an expected attendance calculated from earlier concerts

## Accounting (module)

- **Bookkeeping** — Ledger, transactions, cost centres, budgets and financial years
- **Invoices** — Sales and purchase invoices with VAT per line, and a printable version
- **Bank and SEPA** — Import bank statements, create direct debits, contributions
- **Reports** — Profit and loss, balance sheet and exports

## Members

- **Members and roles** — Administrator, board, music committee, equipment committee, uniforms committee, conductor and member
- **Onboarding** — A checklist for a new administrator, and step-by-step registration of members
- **Invitations** — By link, for someone who already has an account
- **Import** — Members, titles, instruments, equipment, uniforms, concert clothing and contacts from a spreadsheet; see [IMPORTEREN.md](IMPORTEREN.md)
- **Member directory** — With photos, as far as members allow it
- **Custom fields** — The association's own fields
- **Practice (module)** — Log sessions, set goals, practice schedules

## Communication

- **Notifications** — E-mail, push, WhatsApp and Telegram; each member chooses
- **Chat** — Between members and per section
- **News (module)** — Messages with categories
- **Polls (module)** — Single, multiple and ranked choice, anonymous if wanted
- **Mailings (module)** — Bulk mail to a selection of members
- **Contacts (module)** — Venues, sponsors and suppliers
- **Wiki (module)** — Pages with versions and attachments

## Property (module)

- **Instruments** — Loan, maintenance and insurance
- **Uniforms and concert clothing** — Issue, return and dress codes
- **Equipment** — What there is, where it is and in what condition

## Privacy and security

- **Two-step verification** — With an authenticator app; can be made mandatory for the board or for everyone
- **Microsoft sign-in** — Through Entra ID, with synchronisation of members
- **Sessions** — See where you are signed in and end a session
- **Privacy settings** — Each member decides who sees which data
- **Your data** — Download everything Tutti stores about you, or ask for deletion
- **Retention periods** — Per type of data, with a preview of what will be removed
- **Audit log** — Who changed what
- **Separation** — Associations on the same installation never see each other's data

## On every device

- **Phone, tablet and computer** — Every page fits a phone screen
- **Installable** — As an app, without an app store; see [MOBILE_APP.md](MOBILE_APP.md)
- **Offline** — Every page opens without a connection, with what was loaded before
- **Three languages** — Dutch, English and German; the choice belongs to the account
- **Search** — In music, members, orchestras, lists, rehearsals, concerts, tasks, wiki and messages
- **Accessibility** — Built to WCAG 2.1 AA: keyboard control, contrast and screen reader labels
- **Music tools** — Metronome, tuner and pitch pipe
- **Theme** — Colours and logo per association, light and dark

## Running it

- **Self-hosting** — Docker images, or a platform such as Render and Vercel; see [SELF_HOSTING.md](SELF_HOSTING.md)
- **Backups** — On a schedule and by hand, encrypted; see [BACKUP_RESTORE.md](BACKUP_RESTORE.md)
- **Export per association** — All data and files as a ZIP
- **Background jobs** — Survive a restart, with an overview of what failed
- **System status** — Database, disk space and memory
- **REST API** — Documented from the same schemas that validate it; see [API.md](API.md)
