# Quiet account controls

### Requirement: Unlisted administration
#### Scenario: Ordinary navigation
**WHEN** a visitor or any account, including an administrator, views navigation
**THEN** it SHALL omit the Admin link; direct admin routes SHALL preserve existing
server authority and read-only behavior, with return and refresh controls.

### Requirement: Accessible shared theme choice
#### Scenario: Select or restore appearance
**WHEN** either shell loads or a user chooses System, Light or Dark
**THEN** three labeled keyboard-native icon buttons SHALL expose the one selected
choice, preserve forge-theme and keep focus while applying it; System SHALL follow
live OS changes and invalid/stale/absent storage SHALL safely select System.
#### Scenario: Storage failure or cross-tab update
**WHEN** browser storage is unavailable or forge-theme changes in another tab
**THEN** controls SHALL remain functional and cross-tab values SHALL be validated
without introducing another persistence key or changing authentication state.

### Requirement: Familiar authentication decoration
#### Scenario: Sign-in or sign-out action
**WHEN** authentication controls render
**THEN** the existing GitHub SVG SHALL accompany readable action labels without
an external asset request or changed target, POST method or CSRF behavior.

### Requirement: Preserve calm responsive delivery
#### Scenario: Small screen or theme change
**WHEN** the landing, workspace, guide or admin shell is used at390px or desktop
**THEN** controls SHALL remain legible, keyboard-operable and within the viewport;
all service data, authorities, quotas and qualified graph pins SHALL be unchanged.
