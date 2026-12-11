# AI Brain · Neural workshop

Teach a browser-based neural network, inspect its activations, and edit the connections that compute its predictions. [Open AI Brain on GitHub Pages](https://hassanraza-ai.github.io/ai-brain/).

## Tutorials

Select **Tutorials** on the home screen to choose a walkthrough. Each uses a 32-neuron practice brain. Finish or exit to return to your original brain.

- **Drawing** teaches a new shape, adds a connection, and compares scores for the same drawing before and after rewiring. Reopen it as **Tutorial practice** in Brain settings.
- **Agent playground** lets you watch an untrained run, drive the agent to the flag, and train it on your completed route. Compare and replay both runs on the same map. The finished model is available as **Agent tutorial practice** in Brain settings, and its map is **Tutorial route**.

- **Numeric patterns** lets you load a sample greenhouse CSV and train a practice brain. Compare the predicted group and score for each held-out row and see overall accuracy before and after training. The trained model is available as **Numeric tutorial practice** in Brain settings.

## Workspaces

- **Drawing** recognizes the starter shapes and learns new labels. Draw a shape, choose the correct label, and select **Teach example**. Training uses held-out synthetic shape variants to track recognition of the starter labels.
- **Numeric patterns** starts with XOR. Select **Untrained XOR** to teach it from scratch, or import a UTF-8 CSV with a header, finite numeric inputs, and 2–16 categorical labels. The app keeps available examples from each class for training and holds out a portion for evaluation.
- **Agent playground** learns from demonstrations. Use the arrow buttons or focus the grid and press an arrow key. Valid moves become examples when recording is enabled. Pin a baseline, teach and train, then run the same map to compare goal completion, steps, and collisions.

Click a neuron to inspect its activation or click a wire to edit, freeze, or delete it. Drag a plus handle to a destination, or tap the plus and then a highlighted neuron, to add a forward connection. Use **Overview** for a layer summary. **Guided edit** pins a prediction and selects a contributing weight. **Undo edit** restores the previous graph and weights.

Drag a neuron to place it, and drag the background to pan. Use the wheel, pinch, or zoom buttons to zoom. With the canvas focused, the arrow keys pan. With a neuron focused, they move that neuron. AI Brain remembers the node positions and view in the current browser for each saved brain and workspace. The **Minimap** shows the viewport. Click or drag on it to jump to another part of the current graph page. **Fit graph** recenters the view. **Reset layout** restores the default arrangement.

## Network library

Open **Library** from the home screen to save a named private copy, reopen your saved networks, or open an approved public network as a local copy. Private copies stay in the current browser. Use **Export brain** in Brain settings for a transferable backup that includes your graph layouts and training examples.

### Publishing a network

1. Open the network you want to share. In **Library**, expand **Submit this network for publication**, enter a name, and download its public file. Review the exported input names, labels, and model parameters before uploading. The public file includes each workspace’s neuron arrangement and saved view. Training examples stay private.
2. Fork this repository on GitHub and upload the downloaded `.brain.json` file under `library/` on a branch in your fork. Open a pull request against `main`. For example, with a local checkout of your fork, copy the file into `library/`, commit it, push your branch, and open the pull request.
3. The maintainer checks the name, shared data, and model before merging. The site lists approved networks after GitHub Pages deploys. To remove a listing, open its GitHub file and propose deleting it in a pull request. Previously downloaded copies and the repository’s history may retain it.

## Local brains and capacity

The training worker benchmarks candidate networks of 32, 128, 512, and 2,048 hidden neurons. It uses measured inference and training times and an estimated 64 MiB runtime allocation budget. Device capacity controls the initial size of new brains. Each tier reserves a small number of additional hidden neurons for hand editing.

Brain settings lets visitors recalibrate, create a smaller starter brain, reopen other saved brains, or import and export a versioned `.brain.json` file. Training examples and checkpoints live in IndexedDB. An imported graph that exceeds device capacity opens in summary mode and can be exported as-is. Browser storage can be cleared by the user or browser.

## Local development

Use Node.js 24 or newer.

```sh
npm ci
npm run dev
npm test
npm run build
npx playwright install chromium
npx playwright test --workers=1
```

To run the browser checks against an existing deployment, set `AI_BRAIN_URL` to its project URL with a trailing slash. `AI_BRAIN_BROWSER=chrome` uses a locally installed Chrome channel.

## Curate and publish a starter

1. Generate the deterministic starter with `npm run starter:generate`, or export a candidate from the app with a 32-neuron brain. A published starter should have at most 32 hidden neurons in each skill so it can initialize every device tier without pruning.
2. Review the bundled training and evaluation examples before sharing them. They become public with the starter artifact. Set a new version in the candidate's `starter` field.
3. Run `npm run starter:review -- path/to/candidate.brain.json`. Record the resulting drawing, XOR, and agent metrics when updating `public/models/starter.brain.json`. The review uses fixed synthetic shape variants and four grid maps outside the training fixtures.
4. Merge the approved changes to `main`. The Pages workflow builds and tests the static app before publishing it. Visitors can create a new brain from the updated starter and reopen earlier local checkpoints from settings.

Starter **1.0.0** scored **108/108** on the fixed shape set and **4/4** on XOR. The agent reached the goal on **2/4** unseen maps, compared with **0/4** for the untrained baseline. The published starter contains synthetic fixtures only.
