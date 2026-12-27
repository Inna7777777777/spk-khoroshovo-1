## Scope and protected contracts

- [ ] No static public fallback, public landing contract, published Charter or public assets were removed.
- [ ] No Prisma schema/migration, SQL audit trigger, packages/permissions, production env or secrets were weakened/changed without explicit authorization.
- [ ] Server-side permissions and audit logging remain authoritative.
- [ ] No fake budget actuals, meetings, debts or payment-success states were introduced.

## Visual smoke checklist

- [ ] Home at 375/390 px and desktop widths 768/1024/1440; no fixed layer covers content.
- [ ] API 200 renders full content; skeleton appears only while pending.
- [ ] API offline/5xx renders static fallback and «Офлайн-копия» indicator.
- [ ] Login and session after refresh.
- [ ] Cabinet shell/sidebar, table, form, modal and empty-state.
- [ ] Links teal; CTA ochre/gold; no blue/indigo/forest base; gold wrappers visible.
- [ ] Focus ring, keyboard navigation and reduced-motion mode.

## Design-system changes

If this PR changes `apps/web/src/styles.css`, `apps/web/src/main.tsx`, theme tokens or Ant Design ConfigProvider:
- [ ] Include `[design-lock]` in the PR title or body.
- [ ] Explicitly request and obtain owner review before merge.

## Platform smoke

- [ ] `/`, `/api/public/landing`, `/api/health`, `/api/ready`.
- [ ] `/data/landing.json`, public images and public Charter.
- [ ] SEO_INDEXING=false on temporary domains; canonical/OG from PUBLIC_SITE_URL.
- [ ] Payment UI shows only configured methods; success requires server confirmation.
