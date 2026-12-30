<div align="center">

# ViewOnce Bot

Open WhatsApp view-once media — image, video, audio, and text — for owner-only use.

[![Node.js](https://img.shields.io/badge/node-%3E%3D20-3c873a?logo=node.js&logoColor=white)](https://nodejs.org)
[![Baileys](https://img.shields.io/badge/baileys-7.3.1-25d366?logo=whatsapp&logoColor=white)](https://github.com/WhiskeySockets/Baileys)
[![License](https://img.shields.io/badge/license-MIT-3b82f6)](./LICENSE)

</div>

---

## Overview

A small WhatsApp bot built on [Baileys](https://github.com/WhiskeySockets/Baileys) that lets the **owner** open view-once messages the sender intended to vanish after a single read.

Handles all four view-once formats: **image**, **video**, **audio (voice note)**, and **text**.

Only the owner can talk to the bot. Any message from a non-owner is silently ignored — no reply, no rejection, no log noise. The bot number itself counts as an owner automatically.

---

## Requirements

- **Node.js** ≥ 20
- A WhatsApp account (regular number — VoIP/virtual numbers are more likely to get flagged)
- [Baileys](https://github.com/WhiskeySockets/Baileys) `^7.3.1`

```bash
npm install