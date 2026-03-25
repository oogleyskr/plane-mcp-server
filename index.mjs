#!/usr/bin/env node
/**
 * Plane MCP Server
 * 
 * Provides Model Context Protocol tools for interacting with a Plane
 * project management instance. Supports workspace, project, issue,
 * cycle, and module operations.
 * 
 * Environment variables:
 *   PLANE_API_URL    - Plane instance URL (default: https://plane.oogley.net)
 *   PLANE_API_TOKEN  - Personal access token from Plane
 * 
 * Author: oogleyskr (via Claude Code)
 * License: MIT
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const PLANE_API_URL = process.env.PLANE_API_URL || "https://plane.oogley.net";
const PLANE_API_TOKEN = process.env.PLANE_API_TOKEN;

if (!PLANE_API_TOKEN) {
  console.error("PLANE_API_TOKEN environment variable is required");
  process.exit(1);
}

const headers = {
  "X-API-Key": PLANE_API_TOKEN,
  "Content-Type": "application/json",
};

async function planeAPI(method, path, body = null) {
  const url = `${PLANE_API_URL}/api/v1${path}`;
  const opts = { method, headers };
  if (body) opts.body = JSON.stringify(body);
  
  const resp = await fetch(url, opts);
  const text = await resp.text();
  
  if (!resp.ok) {
    throw new Error(`Plane API ${method} ${path}: ${resp.status} ${text}`);
  }
  
  return text ? JSON.parse(text) : null;
}

const server = new McpServer({
  name: "plane",
  version: "1.0.0",
  description: "Plane project management - manage workspaces, projects, issues, cycles, and modules",
});

// ── Workspaces ──────────────────────────────────────────────

server.tool(
  "list_workspaces",
  "List all workspaces you have access to",
  {},
  async () => {
    const data = await planeAPI("GET", "/workspaces/");
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ── Projects ────────────────────────────────────────────────

server.tool(
  "list_projects",
  "List all projects in a workspace",
  { workspace_slug: z.string().describe("Workspace slug") },
  async ({ workspace_slug }) => {
    const data = await planeAPI("GET", `/workspaces/${workspace_slug}/projects/`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "create_project",
  "Create a new project in a workspace",
  {
    workspace_slug: z.string().describe("Workspace slug"),
    name: z.string().describe("Project name"),
    identifier: z.string().max(5).describe("Short identifier (max 5 chars, e.g. 'BILL')"),
    description: z.string().optional().describe("Project description"),
    network: z.enum(["0", "2"]).optional().describe("0=secret, 2=public (default: 2)"),
  },
  async ({ workspace_slug, name, identifier, description, network }) => {
    const body = {
      name,
      identifier: identifier.toUpperCase(),
      description: description || "",
      network: parseInt(network || "2"),
    };
    const data = await planeAPI("POST", `/workspaces/${workspace_slug}/projects/`, body);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "get_project",
  "Get project details",
  {
    workspace_slug: z.string().describe("Workspace slug"),
    project_id: z.string().describe("Project UUID"),
  },
  async ({ workspace_slug, project_id }) => {
    const data = await planeAPI("GET", `/workspaces/${workspace_slug}/projects/${project_id}/`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ── Issues ──────────────────────────────────────────────────

server.tool(
  "list_issues",
  "List issues in a project (supports pagination)",
  {
    workspace_slug: z.string().describe("Workspace slug"),
    project_id: z.string().describe("Project UUID"),
    state: z.string().optional().describe("Filter by state name"),
    priority: z.enum(["urgent", "high", "medium", "low", "none"]).optional().describe("Filter by priority"),
    assignee: z.string().optional().describe("Filter by assignee user ID"),
    cursor: z.string().optional().describe("Pagination cursor"),
  },
  async ({ workspace_slug, project_id, state, priority, assignee, cursor }) => {
    let path = `/workspaces/${workspace_slug}/projects/${project_id}/issues/`;
    const params = new URLSearchParams();
    if (state) params.set("state__name", state);
    if (priority) params.set("priority", priority);
    if (assignee) params.set("assignees", assignee);
    if (cursor) params.set("cursor", cursor);
    const qs = params.toString();
    if (qs) path += `?${qs}`;
    
    const data = await planeAPI("GET", path);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "create_issue",
  "Create a new issue in a project",
  {
    workspace_slug: z.string().describe("Workspace slug"),
    project_id: z.string().describe("Project UUID"),
    name: z.string().describe("Issue title"),
    description_html: z.string().optional().describe("Issue description in HTML"),
    priority: z.enum(["urgent", "high", "medium", "low", "none"]).optional().describe("Priority level"),
    state_id: z.string().optional().describe("State UUID"),
    assignees: z.array(z.string()).optional().describe("Array of assignee user UUIDs"),
    labels: z.array(z.string()).optional().describe("Array of label UUIDs"),
    start_date: z.string().optional().describe("Start date (YYYY-MM-DD)"),
    target_date: z.string().optional().describe("Target date (YYYY-MM-DD)"),
  },
  async ({ workspace_slug, project_id, ...body }) => {
    const data = await planeAPI("POST", `/workspaces/${workspace_slug}/projects/${project_id}/issues/`, body);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "update_issue",
  "Update an existing issue",
  {
    workspace_slug: z.string().describe("Workspace slug"),
    project_id: z.string().describe("Project UUID"),
    issue_id: z.string().describe("Issue UUID"),
    name: z.string().optional().describe("Updated title"),
    description_html: z.string().optional().describe("Updated description HTML"),
    priority: z.enum(["urgent", "high", "medium", "low", "none"]).optional(),
    state_id: z.string().optional().describe("Updated state UUID"),
    assignees: z.array(z.string()).optional(),
    labels: z.array(z.string()).optional(),
    start_date: z.string().optional(),
    target_date: z.string().optional(),
  },
  async ({ workspace_slug, project_id, issue_id, ...body }) => {
    // Filter out undefined values
    const cleanBody = Object.fromEntries(Object.entries(body).filter(([_, v]) => v !== undefined));
    const data = await planeAPI("PATCH", `/workspaces/${workspace_slug}/projects/${project_id}/issues/${issue_id}/`, cleanBody);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "get_issue",
  "Get full details of a specific issue",
  {
    workspace_slug: z.string().describe("Workspace slug"),
    project_id: z.string().describe("Project UUID"),
    issue_id: z.string().describe("Issue UUID"),
  },
  async ({ workspace_slug, project_id, issue_id }) => {
    const data = await planeAPI("GET", `/workspaces/${workspace_slug}/projects/${project_id}/issues/${issue_id}/`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "delete_issue",
  "Delete an issue",
  {
    workspace_slug: z.string().describe("Workspace slug"),
    project_id: z.string().describe("Project UUID"),
    issue_id: z.string().describe("Issue UUID"),
  },
  async ({ workspace_slug, project_id, issue_id }) => {
    await planeAPI("DELETE", `/workspaces/${workspace_slug}/projects/${project_id}/issues/${issue_id}/`);
    return { content: [{ type: "text", text: `Issue ${issue_id} deleted` }] };
  }
);

// ── Issue Comments ──────────────────────────────────────────

server.tool(
  "add_comment",
  "Add a comment to an issue",
  {
    workspace_slug: z.string().describe("Workspace slug"),
    project_id: z.string().describe("Project UUID"),
    issue_id: z.string().describe("Issue UUID"),
    comment_html: z.string().describe("Comment content in HTML"),
  },
  async ({ workspace_slug, project_id, issue_id, comment_html }) => {
    const data = await planeAPI(
      "POST",
      `/workspaces/${workspace_slug}/projects/${project_id}/issues/${issue_id}/comments/`,
      { comment_html }
    );
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ── States ──────────────────────────────────────────────────

server.tool(
  "list_states",
  "List all states (workflow statuses) in a project",
  {
    workspace_slug: z.string().describe("Workspace slug"),
    project_id: z.string().describe("Project UUID"),
  },
  async ({ workspace_slug, project_id }) => {
    const data = await planeAPI("GET", `/workspaces/${workspace_slug}/projects/${project_id}/states/`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ── Labels ──────────────────────────────────────────────────

server.tool(
  "list_labels",
  "List all labels in a project",
  {
    workspace_slug: z.string().describe("Workspace slug"),
    project_id: z.string().describe("Project UUID"),
  },
  async ({ workspace_slug, project_id }) => {
    const data = await planeAPI("GET", `/workspaces/${workspace_slug}/projects/${project_id}/labels/`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "create_label",
  "Create a label in a project",
  {
    workspace_slug: z.string().describe("Workspace slug"),
    project_id: z.string().describe("Project UUID"),
    name: z.string().describe("Label name"),
    color: z.string().optional().describe("Hex color (e.g. '#ff0000')"),
  },
  async ({ workspace_slug, project_id, name, color }) => {
    const body = { name, color: color || "#6366f1" };
    const data = await planeAPI("POST", `/workspaces/${workspace_slug}/projects/${project_id}/labels/`, body);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ── Cycles ──────────────────────────────────────────────────

server.tool(
  "list_cycles",
  "List all cycles (sprints) in a project",
  {
    workspace_slug: z.string().describe("Workspace slug"),
    project_id: z.string().describe("Project UUID"),
  },
  async ({ workspace_slug, project_id }) => {
    const data = await planeAPI("GET", `/workspaces/${workspace_slug}/projects/${project_id}/cycles/`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "create_cycle",
  "Create a new cycle (sprint)",
  {
    workspace_slug: z.string().describe("Workspace slug"),
    project_id: z.string().describe("Project UUID"),
    name: z.string().describe("Cycle name"),
    start_date: z.string().describe("Start date (YYYY-MM-DD)"),
    end_date: z.string().describe("End date (YYYY-MM-DD)"),
    description: z.string().optional(),
  },
  async ({ workspace_slug, project_id, ...body }) => {
    const data = await planeAPI("POST", `/workspaces/${workspace_slug}/projects/${project_id}/cycles/`, body);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ── Modules ─────────────────────────────────────────────────

server.tool(
  "list_modules",
  "List all modules in a project",
  {
    workspace_slug: z.string().describe("Workspace slug"),
    project_id: z.string().describe("Project UUID"),
  },
  async ({ workspace_slug, project_id }) => {
    const data = await planeAPI("GET", `/workspaces/${workspace_slug}/projects/${project_id}/modules/`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ── Members ─────────────────────────────────────────────────

server.tool(
  "list_members",
  "List all members of a workspace",
  {
    workspace_slug: z.string().describe("Workspace slug"),
  },
  async ({ workspace_slug }) => {
    const data = await planeAPI("GET", `/workspaces/${workspace_slug}/members/`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ── Start server ────────────────────────────────────────────

const transport = new StdioServerTransport();
await server.connect(transport);
