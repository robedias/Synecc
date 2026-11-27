# Background media

Put the animated background here as `background.gif` (served at `/media/background.gif`).
It is shown behind the sign-in screen and, when a person turns it on in the profile menu, behind the interface.
Another file name or location can be set with `VITE_BACKGROUND_URL` in `apps/web/.env.local`.
If the file is missing, the screens show the normal palette background.
People who ask their system for reduced motion do not get the animation.

The Keycloak sign-in page uses the same file through the SyNECC login theme (infra/keycloak/themes/synecc, mounted by infra/docker-compose.yml; realm loginTheme = synecc).
