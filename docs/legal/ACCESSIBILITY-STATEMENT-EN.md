# Accessibility Statement — Vivarqo

**Version:** 1.0  
**Last updated:** 12 December 2026

## 1. Scope and commitment

This statement covers the public **vivarqo.it** website and the Vivarqo service accessed through a browser, including the web interface that can be installed as a Progressive Web App (PWA).

The service is operated by **Simone Vaira**, an Italian sole trader registered for VAT under number **13308020018**, with registered address at **Via Varaita 10, 10126 Turin (TO), Italy**.

Vivarqo treats accessibility as a design and maintenance requirement. **WCAG 2.2 Level AA** is the technical design target; **EN 301 549** is an additional technical reference where applicable.

This page is the operator's published accessibility information statement. It is not an independent certification or a declaration of full conformance.

## 2. Legal scope

Italian Legislative Decree 82/2022 implements the European accessibility requirements for certain products and services. The decree applies from 28 June 2025 to services within its scope, including, subject to the conditions set by the law, e-commerce services provided to consumers.

Micro-enterprises providing services are excluded from the obligations of the decree. Microenterprise status must be assessed against the headcount and financial thresholds set by EU law and is not automatically inferred from the sole-trader legal form. This statement does not assert that the operator either qualifies or does not qualify for that exemption.

The information published here describes Vivarqo's accessibility features and checks. It does not replace any formal obligations or statements that may apply to the operator and the service under the relevant law.

## 3. Implemented accessibility features

The interface includes a skip link to the main content, visible focus indicators, accessible control labels, status messages, keyboard navigation, focus management in certain dialogs and responsive layouts for different screen sizes.

The design system defines readable minimum sizes for operational text and controls, touch targets of at least 44 px for primary controls, and specific table and navigation behaviours on mobile devices. Light and dark themes are available.

## 4. Checks and conformance

The project's E2E suite includes automated Playwright and axe checks on the main authenticated areas:

- today, animals and feeding;
- tasks, calendar, reproduction and clutches;
- inventory, documents and finances;
- settings, notifications and subscription;
- imports and exports.

The scans use automated WCAG 2.0 and 2.1 Level A/AA rules and WCAG 2.2 Level AA rules, and are configured to run in both light and dark themes.

Some keyboard workflows are also tested: reaching the skip link and main content, moving between tabs with arrow and Home keys, opening and closing the mobile menu, dialog focus management and focus restoration after closing. Dedicated tests cover text readability, control sizing, touch targets and the contrast of selected actions in both themes.

These automated checks cover selected workflows and components, not every combination of page, content, device and assistive technology. As of the date of this statement, a complete manual audit of every screen with multiple screen readers and assistive technologies has not been documented. For this reason, the operator does not claim that every part of the service fully conforms to WCAG 2.2 Level AA or EN 301 549, and does not claim independent certification. The assessment is partial and accessibility improvements remain ongoing.

## 5. Known limitations and continuous improvement

A complete, verified inventory of all remaining barriers is not currently available. Automated checks may not detect difficulties involving comprehension, reading order, prolonged use, complex interactions or compatibility with specific assistive technologies.

In particular, extended workflows, complex tables, calendars, charts, imports and dialogs also require manual testing. Reports received are used to identify and prioritise fixes.

This statement is updated when the service, test coverage or accessibility features change materially.

## 6. Reporting accessibility barriers and support

To report an accessibility barrier or request help using a feature, use the public [Help Center](/help) form or send a message to the certified email address (PEC) **simonevaira@postecertifica.it**.

Include the affected page, the action you were attempting, your device, browser and, where possible, the assistive technology used. Do not send passwords, tokens or other sign-in credentials.

The public form does not require an account, but it may be temporarily unavailable. The PEC address stated in this declaration is available as an alternative contact channel.

## 7. References

The main references used for design and assessment are:

- [Web Content Accessibility Guidelines (WCAG) 2.2](https://www.w3.org/TR/WCAG22/), Level AA;
- EN 301 549, where applicable;
- Italian Legislative Decree 82/2022;
- AgID service accessibility guidelines.

Referencing a standard or law does not, by itself, constitute a conformance claim.
