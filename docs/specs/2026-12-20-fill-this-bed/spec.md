# Fill this bed (roadmap 1.10)

When a resident's last day is set (notice confirmed, or set by the owner), the bed is
**opening**. The owner home lists opening beds with **Fill this bed**. These are the only
marketing messages DwellDesk sends, and only through the owner's own WhatsApp.

## Fill this bed (owner only)

- Header: Room · bed, room type, free from <day after the last day>, standard rent.
- **People who asked for alerts**: enquiries at this PG that ticked the WhatsApp opt-in, are not
  moved in or closed, asked for this room type (or Any), and are under 90 days old. Each has
  **WhatsApp** with the message ready:
  "Hi Riya! A 2-share opens at Sunrise Koramangala on 1 Jan, ₹9,000/month. Want to see it?
  Reply here, or see the rooms: <desk link>". Pressing it logs the send; the row then shows
  "Sent 20 Dec". Without a WhatsApp provider (1.15) the owner's own WhatsApp sends it.
- **Ask your residents**: reward picker (No reward, ₹500 off, ₹1,000 off, ₹2,000 off next month)
  → a group message: "A 2-share opens on 1 Jan. Know someone looking? Send them <desk link>.
  If they move in, you get ₹1,000 off next month's rent." Copy / WhatsApp. Sharing logs the ask
  (bed, opening day, reward). Applying the reward stays with the owner (a one-off credit).

## Data

- `bed_alerts` (insert-only log: bed, opening day, enquiry, sent by, at), unique per
  bed + opening day + enquiry. `referral_asks` (insert-only: bed, opening day, reward, by, at).
- RLS forced, owners read; writes only through `note_bed_alert` and `note_referral_ask`.
- `fill_bed_view(bed)`: owner only; the bed's opening, matches and what was sent.
