# Deployment

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Build

```bash
npm run build
```

## GitHub Upload

The intended first repository is a private GitHub repository named `cospace-decision-platform`.

Recommended CLI flow after GitHub CLI is installed and authenticated:

```bash
git init
git add .
git commit -m "init cospace decision platform prototype"
git tag prototype-0.1-baseline
gh repo create cospace-decision-platform --private --source=. --remote=origin --push
git push origin prototype-0.1-baseline
```

Manual remote flow, if the private repository was created on github.com first:

```bash
git remote add origin <your GitHub repository URL>
git push -u origin main
git push origin prototype-0.1-baseline
```

If GitHub CLI is not installed:

```bash
winget install --id GitHub.cli -e --source winget
gh auth login
```

Do not push to an existing repository unless it is empty or you have confirmed that this project belongs there.

## Baseline Recovery

To return to the first stable published baseline:

```bash
git checkout prototype-0.1-baseline
```

To continue work from that point:

```bash
git checkout -b restore/prototype-0.1-baseline prototype-0.1-baseline
```

## Vercel Deployment

1. Push the project to GitHub.
2. Open Vercel.
3. Choose Add New Project.
4. Import the Git repository.
5. Select the CoSpace repository.
6. Framework should be auto-detected as Next.js.
7. Keep default build and output settings.
8. Click Deploy.

## Common Errors

- Dependency install fails: check network and Node version.
- Build fails: run `npm run build` locally and inspect the first TypeScript error.
- Vercel cannot find project: confirm repository access and branch.
- Stale deployment: open the Vercel project dashboard and choose Redeploy.

## Build Logs

Open the Vercel deployment detail page, then inspect Build Logs. The first TypeScript or module resolution error is usually the real failure.
