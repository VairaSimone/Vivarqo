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

## 4. Legal scope and applicability

Italian Legislative Decree 82/2022 implements the European accessibility requirements for certain products and services. The obligations apply from 28 June 2025 to services within scope, including e-commerce services provided to consumers. Offering a subscription and concluding the contract through a website or application may require a specific assessment of whether Vivarqo falls within scope.

Micro-enterprises providing services are exempt from the obligations of the decree. The exemption cannot be assumed merely because the operator is an individual or a new business: the EU definition of a micro-enterprise, headcount, financial figures and the nature of the service must be checked. The AgID Guidelines on service accessibility, version 1.0 dated 4 March 2026, are the relevant national operational guidance to consider.

Applicability for the actual Vivarqo operator cannot be determined from the repository and remains to be assessed. Regardless of any formal exemption, Vivarqo retains accessibility as a product-design objective.

## 5. Reporting barriers

To report a barrier or request help accessing a feature, use the public Help Center form. Include the affected page, the action you were attempting, your device, browser and, where possible, the assistive technology used. Do not submit passwords, tokens or confidential data through the form.

Before approval, the operator must appoint a contact person, define an accessible alternative channel and publish verified contact details.

## 6. Review

This statement must be updated after a review of the deployed product, material interface changes and assessment of the operator's applicable obligations.
