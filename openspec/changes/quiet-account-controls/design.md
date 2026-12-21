# Design

Share local static SVG icons and a native-button System/Light/Dark switch between
landing and authenticated shells. Accessible labels, pressed selection, visible
focus and titles accompany icons. Preserve forge-theme storage; System resolves
the actual OS preference and follows changes. Storage failures keep controls
usable; invalid values select System. Cross-tab changes update both shells.

Remove only the Admin navigation entry. /admin and /v1/admin/overview retain all
current session/numeric-identity/Authorization refusal and snapshot safeguards.
This supersedes only the explicit-navigation clause of admin-observability;
unlisted navigation does not replace authorization. Return/refresh links remain.

Reuse the existing GitHub graphic with readable sign-in/out labels. Logout stays
POST with its current CSRF field. No external assets/dependencies, paid UX run,
authentication API, credential, schema, quota, artifact or worker-pin changes.
