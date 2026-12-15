# ADR-027: Invite only, with requests approved by the administrator

- **Status:** Accepted
- **Date:** 2026-12-15

## Context

ADR-024 (which superseded ADR-008) lets a person create an account in three ways: as the administrator, with an email address on the allowlist, or through a valid invitation link to a list. Any list owner can create such a link (SH-01), and the link creates an account for a person who has none (SH-02). That person can then create lists and invite more people.

So the administrator does not decide who joins. The circle grows from user to user, and the administrator learns of a new user only afterwards, on the admin page (AD-03), and can at most block them (AD-04). This goes against the intent of the requirements: Muni is for a small, known circle (section 12, under 20 users), and the administrator "decides who may sign in" (section 3). AC-13 was written as a Should setting to close the gap, but no feature builds it.

The project owner wants Muni to be clearly invite-only, with exclusive access. People should be able to ask to join, and the administrator should get help from the system to decide: how many users there are against a limit, whether the users are active, who vouches for the person, and later cost and health.

## Decision

- **Only the administrator lets new people in.** A new account is created only:
  - for the administrator (AC-11);
  - for an email address on the allowlist (AC-12);
  - through the administrator's invitation link to Muni (AD-10);
  - or after the administrator approves a request to join (AD-11).

  This is always so. It is not a setting, and it replaces AC-13.
- **A list invitation to a person without an account becomes a request to join.** The owner who created the link backs the request. When the person signs in from the link, they are told that the administrator approves new people first, and a request is created. When it is approved, the person's account is created and they join the list. A list invitation to a person who already has an account works as before, with no approval.
- **A person without an invitation can ask to join.** When sign-in is refused, the person can send a request without a backer, with an optional short message. The administrator can turn this off, and the number of open requests without a backer is limited.
- **Requests are decided by hand on the admin page.** The administrator gets a push notification for each new request. They approve or decline each one, and there is no automatic approval. Requests that are not decided expire.
- **The system gives decision support, not decisions.** Each request shows signals and warnings: users against a user limit, active users, the backer's record, and open requests. Cost against the budget and the installation's health are added when feature 8 builds them (AD-12). The user limit is soft: the administrator can approve above it after a warning.
- **No email.** Muni still sends no email and has no email service (SH-08 says the same of adding users). A person learns the outcome when they next open the link or sign in. The backing owner gets a push notification with the outcome.
- **A request keeps as little as possible.** It holds the name and email address from the person's sign-in, their sign-in identity, an optional message, and the backer and invitation if any. The name, email address, identity and message are cleared when the request is declined, withdrawn or expires, and when it is approved, since the account then holds what is needed. The row is kept without them, for counts (ADR-011, NF-13). After a decline or expiry, the row keeps a one-way fingerprint of the sign-in identity for 30 days, so that the person is told the outcome when they sign in again and cannot send a new request in that time; then the fingerprint is cleared too.
- **Who runs Muni is shown only as the administrator writes it.** Pages that people without an account see, such as the sign-in page, never show the administrator's name or email address. The administrator can write an optional short text, such as "Run by the Hvammen family", which those pages show.
- **The allowlist stays as ADR-024 decided:** a table in the database, managed on the admin page.
- The rest of ADR-024 is unchanged: the administrator is set in configuration, invitation links to lists are created by owners, and the administrator has no access to other people's lists.

## Consequences

- The administrator decides on every new person, and sees who vouches for them, before the person has any access.
- Muni says that it is invite-only wherever it matters: on the sign-in page, when sign-in is refused, when an owner shares a list, on the invitation, and in settings. Users know the rules before they invite someone.
- Sharing a list with a new person now waits for the administrator. The owner sees "Waiting for approval" and is told the outcome. With a circle of under 20 users and a push notification to the administrator, the wait should be short, but it is no longer instant.
- Requirements change: SH-02, AC-10 and AD-06 are rewritten, AC-13 is replaced, AD-10 and AD-11 are rewritten, and new requirements cover the user limit, the decision support and the invite-only messages. Section 10 gets a JoinRequest entity.
- A request holds personal data about someone who is not a user. It must be cleared as decided above, and never logged (ADR-014).
- An installation updated to this version keeps its users. Open list invitation links stay valid, but a new person who uses one now creates a request instead of an account. The release notes say so.
- The decision support for cost and health depends on feature 8 (AD-12), and possibly on the app reading Azure figures, which needs its own ADR.
- Keep an eye on spam: anyone with a Microsoft account can send a request without a backer. The limit on open requests and the switch to turn them off are the safeguards.

## Alternatives considered

- **Keep it open (ADR-024 as it is).** Simplest for users, but the administrator does not control who joins, which is the problem this ADR solves.
- **AC-13 as an always-on rule, with no requests.** A list invitation would work only for people with an account, and the administrator would let new people in by the allowlist or an invitation to Muni first. Simple to build, but the owner must contact the administrator outside Muni, and there is no "request to join".
- **Limits per owner or in total, with no approval.** Some control, but the limit is arbitrary, and people the administrator has never seen still get in.
- **Automatic approval when all signals are fine.** Less work for the administrator, but it moves the decision away from them. It can be added later as a setting.
- **Email to the person about the outcome.** Clearer for the person, but it needs an email service, its cost and its own ADR. The person can check by opening the link or signing in again.
