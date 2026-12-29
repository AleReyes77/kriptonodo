# KriptoNodo

[Español](README.es.md)

One web3 system to pay, get paid and save with people you don't know. Money sits in smart contracts and moves when the agreement is met, with no company holding it in between.

It runs end to end on your computer with a simulated network and test money. You need no wallet, no crypto and no third-party accounts. The interface is in Spanish.

> **Status:** demo. The contracts have not been externally audited. Do not use them with real money.

## What it does

| Module | Problem | How |
|---|---|---|
| **Escrow** | Paying for work in stages without a middleman | Each stage is released when a Pull Request is approved or merged, an API answers correctly in production, an encrypted file is delivered, or the client approves |
| **Offline payments** | Paying where there is no internet | A signed voucher goes from screen to screen as a QR code or text. It settles by itself when either side is back online |
| **Pay per second** | Using a service without a subscription | You set a cap and sign the time you actually use. Closing or hiding the tab stops the charge and the rest goes back to you |
| **Web integrity** | Cloned pages that steal signatures | Every signature carries the domain and the hash of the code. The contract rejects those that don't match the registry |
| **Reputation** | Proving you keep your word without giving your identity | Zero-knowledge proof: you show you belong to the group of people who deliver, without saying which one you are. There are two groups: people who deliver on time and active developers |
| **Credit** | Borrowing without documents or a card | Someone deposits a loan and sets its terms. Whoever proves their reputation receives it instantly, from an account that doesn't say who they are. If they don't pay, they lose the collateral and it goes on record |
| **Access** | Content and tools for those who earned it | The same proof opens a guide, a file or a tool for some days, with no sign-up and without the publisher knowing who came in |
| **Savings circles** | Tandas and cuchubales where nobody can run off with the money | Everyone sees every contribution. In shielded mode, whoever collects early has what they still owe set aside |
| **Bounties** | Small rewards for open source bugs | The first merged solution is paid instantly |

All nine share one account, one balance and one history: what you deliver in one counts as reputation in the others.

## Getting started

You need Node.js 24 or newer.

```
npm install
npm start
```

Open `http://localhost:5610`. In VS Code, F5 works too.

The first run takes a little longer: it compiles the contracts and downloads the Semaphore circuit (about 5 MB), whose hash is checked.

Every start begins from scratch, with a month of sample history and practice neighbours who accept deals and pay their shares. The **Banco de pruebas** (test bench) in the sidebar moves the clock forward, approves practice Pull Requests and takes the practice API down.

Port 5611 serves a fake copy of the site, so you can watch the contract reject its signatures.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Builds and starts everything |
| `npm test` | 62 tests of the contracts and the protected content |
| `npm run test:navegador` | Walks through the built system in Chrome or Edge |
| `npm run typecheck` | Checks types |
| `npm run ipfs` | Packs the site into `salida/kriptonodo.car` and computes its CID, without uploading it |
| `npm run desplegar` | Deploys the contracts to Base Sepolia or Polygon Amoy |

## Using a public testnet

1. Copy `.env.example` to `.env` and fill it in with an account that only holds test funds.
2. `npm run build`
3. `npm run desplegar`
4. `npm start`

The deploy script refuses to run on networks with real money.

## Documentation

In Spanish: [architecture](docs/ARQUITECTURA.md) and [security](docs/SEGURIDAD.md).

## License

[AGPL-3.0-or-later](LICENSE)
