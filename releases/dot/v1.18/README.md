# Dot v1.18

This directory preserves the archived Instagram Default Reply code. The checked-in playbook is the approved v1.20 text. This directory is outside the production deployment workflow.

Set DOT_CALLBACK_SHA256 and DOT_SWEEP_SHA256 via private production configuration. Set the comma-separated DOT_OWNER_FIXTURE_CONTACT_IDS only for approved owner fixtures. Ordinary assessment lookups go through PREPHUB sign-in. The current PREPHUB database functions and scheduled worker are platform dependencies.

Preserve callback authentication, the 24-hour messaging window, and the assessment site's consent controls when restoring this release. Dot requests no SMS consent and sends no SMS.
