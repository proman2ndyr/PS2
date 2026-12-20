# Google Calendar and Meet acceptance test

## What has and has not been tested

The local simulator makes no real Google or email requests. The test suite uses mock OAuth and Calendar responses, including failed, pending and duplicate-create responses. No live organizer was connected during development. Complete the following steps with test recipients who have agreed to receive invitations. Do not paste tokens into a chat, commit credentials or switch on live delivery with the distributed sample addresses.

## Configure an isolated test environment

1. Use a separate project folder, a fresh persistent database, a private file root and a dedicated Google organizer account that can create Meet conferences. Select an organizer-owned test calendar. Prefer an explicit calendar ID so that a later change of organizer cannot silently change the meaning of primary.
2. In [Google Cloud Console](https://console.cloud.google.com/) enable Google Calendar API. Configure the OAuth consent screen, add the organizer as a test user where required, and create a web application OAuth client. Register the exact redirect URI obtained by appending /api/schedule/callback to your HTTPS APP_ORIGIN. For example, if the origin is https://event.example.org then the redirect is https://event.example.org/api/schedule/callback.
3. Configure the live settings from README.md in a private .env or a secret manager. Use DEMO_MODE=false and SEED_ON_START=false, a stable APP_SECRET, the real admin email and a Resend sender and API key. Supply GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_CALENDAR_ID. Configure the same origin on the HTTPS reverse proxy. Allow outbound HTTPS to the mail service, Google OAuth and Calendar APIs.
4. Replace the demo JSON with validated, consented test data outside the source directory. Set SEED_PATH and FILE_ROOT explicitly. Include at least two eligible teams, one assigned judge and real test inboxes for the leaders and members. Import once with node server.js --seed and then start node server.js. Check that the terminal reports LIVE. A working email provider is needed to receive the admin OTP.
5. Sign in as Admin. Open Calendar → Connect Google Calendar and grant the organizer-owned events scope. The callback checks a one-use state tied to the admin session. The refresh token is encrypted in SQLite with a key derived from APP_SECRET. Access tokens stay in process memory. Protect and back up the secret separately. A new secret requires reconnecting the organizer.

## Live pass criteria

- Create a future Online window, send forms and confirm receipt for a judge and a leader. Remind nonrespondents. Check the invitation opens the intended window and requires sign-in.
- Confirm two valid bookings. Wait for synchronization and refresh Calendar. Each event should have its own Google event ID and Meet conference. Confirm both links open the correct Google meeting. Confirm calendar invitations and portal emails reach all registered members and all assigned judges. Google-generated invitations and the app's transactional confirmations are separate messages.
- Check reserved times, edge buffers, recurrence of a conflict denial, no unrelated meetings, and a member’s inability to change the leader’s response. Try an unauthorized role on a separate browser profile.
- Reschedule and verify that the same external event moves and no duplicate appears. Manually change a time in the test calendar, then use Check Google sync. Expect Discrepancy. Inspect the organizer event before using Restore Google event details. A deleted external event can require cancellation and a fresh local booking.
- Allow a reminder to become due. Confirm that it arrives once. Cancel the test booking, verify the external cancellation, and check participant notices. A provider outage must leave a visible failed job. Restore access and retry without creating another local reservation.
- Check real delivery and bounce information with your provider. A successful API response means the message was accepted for delivery. It cannot confirm that the user read it.

## Implementation notes

The calendar adapter uses the OAuth web server flow, offline consent, calendar.events.owned and a stored calendar ID. The server supplies a stable event ID for create retries. It requests a Meet conference with conferenceDataVersion=1 and a unique request ID. A pending operation is polled. A reported conference creation failure receives a fresh conference request ID on retry. A normal reschedule patches the same event. Cancellation deletes that event with attendee notifications. The worker checks scheduled events periodically while Node is running. The server checks start, end, status and attendee addresses. Reconciliation is polling-based, without a push subscription or unrelated free/busy access.

### Official references

- [Web-server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server)
- [Calendar scopes](https://developers.google.com/workspace/calendar/api/auth)
- [Creating events and conferences](https://developers.google.com/workspace/calendar/api/guides/create-events)
- [Insert an event](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert)
- [Patch an event](https://developers.google.com/workspace/calendar/api/v3/reference/events/patch)
- [Delete an event](https://developers.google.com/workspace/calendar/api/v3/reference/events/delete)
- [Resend email API](https://resend.com/docs/api-reference/emails/send-email)
