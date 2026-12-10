# Accessibility statement — Vivarqo

**Version:** 0.2-review  
**Updated:** 10 December 2026  
**Status:** draft for review; this is not a certification or conformance claim.

## 1. Commitment and target

Vivarqo aims to be usable by people with different accessibility needs. The internal design target is WCAG 2.2 Level AA, with attention to keyboard access, focus, contrast, labels, status messages, touch targets, text resizing, responsive layouts and assistive technologies.

This target does not mean that every page and workflow is already conformant. No independent certification or blanket claim of WCAG 2.2 AA, EN 301 549 or European Accessibility Act conformance is made.

## 2. Features and checks present in the repository

The frontend includes automated Playwright and axe checks, contrast checks in light and dark themes, keyboard checks and responsive verification. It also includes control labels, status messages, mobile layouts and focus management for certain dialogs.

Automated tests are one part of the process and do not replace a full manual assessment with screen readers, keyboard and assistive technologies.

## 3. Limitations and checks to complete

Before issuing a final statement, the following must be manually reviewed:
- registration, login, password reset and session management;
- dashboard, calendar, tables, filters and pagination;
- complex forms, dialogs, errors and loading states;
- document and photo uploads;
- settings, subscriptions, imports/exports and privacy requests;
- mobile navigation and public pages;
- keyboard-only use, screen readers, magnification, zoom and contrast.

Remaining barriers must be recorded with the affected page, criterion, impact, priority and remediation plan. Unmeasured results must not be claimed.

## 4. Legal scope

Italian Legislative Decree 82/2022 implements the European accessibility rules for certain products and services, including some e-commerce services. Its applicability to Vivarqo's operator, including any exemption for micro-enterprises providing services, must be assessed based on legal form, headcount, financial figures and the nature of the offering. This assessment cannot be inferred from the repository.

Regardless of formal obligations, Vivarqo maintains accessibility as a product-quality objective.

## 5. Reporting barriers

To report a barrier or request help accessing a feature, use the public Help Center form. Include the affected page, the action you were attempting, your device, browser and, where possible, the assistive technology used. Do not submit passwords, tokens or confidential data through the form.

Before approval, the operator must appoint a contact person, define an accessible alternative channel and publish verified contact details.

## 6. Review

This statement must be updated after a review of the deployed product, material interface changes and assessment of the operator's applicable obligations.
