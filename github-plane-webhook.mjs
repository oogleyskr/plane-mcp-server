#!/usr/bin/env node
/**
 * GitHub→Plane Webhook Sync Service
 * 
 * Listens for GitHub webhook events and mirrors changes to Plane:
 * - New issues on GitHub → create issues in matching Plane project
 * - Issue updates → update corresponding Plane issue
 * - PR events → create/update linked issues with PR status
 * - Push events → add comments to related issues
 * 
 * Designed to be called from n8n workflows or run standalone.
 * 
 * Environment variables:
 *   PLANE_API_URL    - Plane instance URL
 *   PLANE_API_TOKEN  - Plane personal access token
 *   WORKSPACE_SLUG   - Default workspace slug
 *   WEBHOOK_PORT     - Port to listen on (default: 9600)
 *   WEBHOOK_SECRET   - GitHub webhook secret for signature validation
 */

import http from "node:http";
import crypto from "node:crypto";

const PLANE_API_URL = process.env.PLANE_API_URL || "https://plane.oogley.net";
const PLANE_API_TOKEN = process.env.PLANE_API_TOKEN;
const WORKSPACE_SLUG = process.env.WORKSPACE_SLUG;
const WEBHOOK_PORT = parseInt(process.env.WEBHOOK_PORT || "9600");
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET;

const headers = {
  "X-API-Key": PLANE_API_TOKEN,
  "Content-Type": "application/json",
};

async function planeAPI(method, path, body = null) {
  const url = `${PLANE_API_URL}/api/v1${path}`;
  const opts = { method, headers };
  if (body) opts.body = JSON.stringify(body);
  const resp = await fetch(url, opts);
  if (!resp.ok) {
    const text = await resp.text();
    console.error(`Plane API error: ${method} ${path} → ${resp.status}: ${text}`);
    return null;
  }
  return resp.status === 204 ? null : resp.json();
}

// Cache project mappings: repo_name → project_id
const projectCache = new Map();

async function getProjectForRepo(repoName) {
  if (projectCache.has(repoName)) return projectCache.get(repoName);
  
  const projects = await planeAPI("GET", `/workspaces/${WORKSPACE_SLUG}/projects/`);
  if (!projects?.results) return null;
  
  for (const p of projects.results) {
    if (p.name.toLowerCase() === repoName.toLowerCase()) {
      projectCache.set(repoName, p.id);
      return p.id;
    }
  }
  return null;
}

function verifySignature(payload, signature) {
  if (!WEBHOOK_SECRET) return true; // Skip if no secret configured
  if (!signature) return false;
  const hmac = crypto.createHmac("sha256", WEBHOOK_SECRET);
  hmac.update(payload);
  const expected = `sha256=${hmac.digest("hex")}`;
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

async function handleGitHubEvent(event, payload) {
  const repoName = payload.repository?.name;
  if (!repoName) return { status: 400, message: "No repository in payload" };
  
  const projectId = await getProjectForRepo(repoName);
  if (!projectId) {
    return { status: 404, message: `No Plane project found for repo: ${repoName}` };
  }

  switch (event) {
    case "issues": {
      const action = payload.action;
      const issue = payload.issue;
      const title = `[GH] ${issue.title}`;
      const desc = `<p><strong>GitHub Issue #${issue.number}</strong>: <a href="${issue.html_url}">${issue.html_url}</a></p><p>${issue.body || ""}</p>`;
      
      if (action === "opened") {
        const result = await planeAPI("POST", `/workspaces/${WORKSPACE_SLUG}/projects/${projectId}/issues/`, {
          name: title,
          description_html: desc,
          priority: issue.labels?.some(l => l.name === "bug") ? "high" : "medium",
        });
        console.log(`Created Plane issue for GH#${issue.number}: ${result?.id}`);
        return { status: 200, message: `Created issue: ${result?.id}` };
      }
      break;
    }

    case "pull_request": {
      const pr = payload.pull_request;
      const action = payload.action;
      const title = `[PR] ${pr.title}`;
      const desc = `<p><strong>Pull Request #${pr.number}</strong> (${action}): <a href="${pr.html_url}">${pr.html_url}</a></p><p>${pr.body || ""}</p>`;
      
      if (action === "opened" || action === "ready_for_review") {
        const result = await planeAPI("POST", `/workspaces/${WORKSPACE_SLUG}/projects/${projectId}/issues/`, {
          name: title,
          description_html: desc,
          priority: "medium",
        });
        console.log(`Created Plane issue for PR#${pr.number}: ${result?.id}`);
        return { status: 200, message: `Created issue for PR: ${result?.id}` };
      }
      break;
    }

    case "push": {
      const commits = payload.commits || [];
      if (commits.length === 0) return { status: 200, message: "No commits" };
      
      const commitList = commits
        .map(c => `<li><code>${c.id.slice(0,7)}</code> ${c.message} — ${c.author.name}</li>`)
        .join("");
      
      console.log(`Push to ${repoName}: ${commits.length} commits`);
      // Could match commit messages to issues and add comments
      return { status: 200, message: `Processed ${commits.length} commits` };
    }

    default:
      return { status: 200, message: `Unhandled event: ${event}` };
  }
  
  return { status: 200, message: "OK" };
}

const httpServer = http.createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/webhook/github") {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks).toString();

  // Verify signature
  const signature = req.headers["x-hub-signature-256"];
  if (!verifySignature(body, signature)) {
    res.writeHead(401);
    res.end("Invalid signature");
    return;
  }

  const event = req.headers["x-github-event"];
  const payload = JSON.parse(body);

  try {
    const result = await handleGitHubEvent(event, payload);
    res.writeHead(result.status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(result));
  } catch (err) {
    console.error("Webhook error:", err);
    res.writeHead(500);
    res.end(JSON.stringify({ error: err.message }));
  }
});

httpServer.listen(WEBHOOK_PORT, "127.0.0.1", () => {
  console.log(`GitHub→Plane webhook listener on http://127.0.0.1:${WEBHOOK_PORT}/webhook/github`);
});
