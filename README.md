# HAL Web Demo

A React and TypeScript browser demo for the HAL Inference API. Vite builds the static site for GitHub Pages.

## Features

- Upload an MP4, poll the job, and retrieve the inference result over presigned S3 URLs.
- Load a result by GUID from its original stack and organization.
- View per-hand HAL, a playable shoulder–elbow–wrist linkage, and wrist-motion plots for 0.7.x results. The linkage follows the video for a new upload and can play from the result alone. For 0.8.x VLM results, view Bounded Sigmoid HAL and a two-lane Work and Elements timeline below the video. Select an interval to seek when the original clip is loaded.

## Getting Started

### Prerequisites

- Node.js 20 or newer and npm
- A HAL API key for the stack you intend to use

### Installation

```bash
# Install dependencies
npm install

# Run development server
npm run dev

# Build for production
npm run build

# Preview production build
npm run preview
```

### Deployment to GitHub Pages

A push to `main` starts the [Pages workflow](.github/workflows/deploy.yaml). It builds the Vite bundle and deploys `dist` to GitHub Pages. The Vite base path is `/hal-web-demo/`.

## Project Structure

```
hal-web-demo/
├── src/
│   ├── components/
│   │   ├── MetricCard.tsx       # Metric display component
│   │   ├── ModelSelector.tsx    # Model version selector
│   │   ├── StatusBlock.tsx      # Status message display
│   │   └── Timeline.tsx         # Work and Elements intervals
│   ├── services/
│   │   └── api.ts               # AWS API service layer
│   ├── App.tsx                  # Main application component
│   ├── main.tsx                 # Application entry point
│   ├── types.ts                 # TypeScript type definitions
│   └── index.css                # Global styles
├── index.html                   # HTML template
├── package.json
├── vite.config.ts
├── tailwind.config.js
└── tsconfig.json
```

## Usage

1. Select **Production** or **Development**, enter the organization and a matching API key, and select **Connect**.
2. Select an MP4 and the inference model. The health response selects the default model, currently `0.7.0` on both stacks. If health is unavailable, **Use documented models** offers the known versions while the job routes still validate your key.
3. Select **Upload to AWS**. Keep the job GUID if you want to open the result again.
4. To open an existing result, reconnect to its original stack and organization, then select **Visualize Previous Run** and enter the GUID. The 0.7.x linkage plays directly from the result. To pair a previous run with a video overlay, select its original MP4 before looking up the GUID.

## HAL API v2 routing

| Stack | Route prefix | Default organization in this demo | Key |
| --- | --- | --- | --- |
| Production | Omitted | `dev` | Production or demo |
| Development | `/dev` | `ergofactor` | Development |

The organization is editable. The production default preserves the demo's existing `/upload/dev/{filename}` route. A development upload uses `/dev/upload/{org}/{filename}`. The browser sends the key to HAL API calls and sends uploaded bytes or fetches results directly at the returned S3 URLs.

The demo calls `GET /health`, `GET /upload/{org}/{filename}`, `GET /status/{org}/{guid}`, and `GET /download/{org}/{guid}` under the selected prefix. It sends `x-api-version` on upload initialization and retries `409 RESULT_NOT_READY` after the server's delay. Development-only models appear when the development health endpoint advertises them. Pre-migration GUIDs were archived.

## License

Proprietary - All rights reserved

## Legacy Version

The previous vanilla JavaScript implementation is preserved in `index-legacy.html` for reference.
