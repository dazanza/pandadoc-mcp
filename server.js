import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const apiKey = process.env.PANDADOC_API_KEY;
if (!apiKey) {
  console.error("PANDADOC_API_KEY environment variable is required");
  process.exit(1);
}

const BASE_URL = "https://api.pandadoc.com/public/v1";
const headers = {
  Authorization: `API-Key ${apiKey}`,
  "Content-Type": "application/json",
};

async function pandadocFetch(path, options = {}) {
  const url = `${BASE_URL}${path}`;
  const res = await fetch(url, {
    headers,
    ...options,
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`PandaDoc API ${res.status}: ${body}`);
  }
  // Some endpoints return 204 No Content
  if (res.status === 204) return { success: true };
  return res.json();
}

const server = new McpServer({
  name: "pandadoc",
  version: "1.0.0",
});

// --- Tool 1: List Templates ---
server.tool(
  "list_templates",
  "List available PandaDoc templates. Returns template IDs needed for document creation.",
  {
    count: z
      .number()
      .optional()
      .describe("Number of results to return (default 50)"),
    page: z.number().optional().describe("Page number for pagination"),
    q: z.string().optional().describe("Search query to filter templates by name"),
  },
  async ({ count, page, q }) => {
    const params = new URLSearchParams();
    if (count) params.set("count", count);
    if (page) params.set("page", page);
    if (q) params.set("q", q);
    const qs = params.toString();
    const response = await pandadocFetch(`/templates${qs ? `?${qs}` : ""}`);
    const templates = (response.results || []).map((t) => ({
      id: t.id,
      name: t.name,
      date_created: t.date_created,
      date_modified: t.date_modified,
      version: t.version,
    }));
    return {
      content: [{ type: "text", text: JSON.stringify(templates, null, 2) }],
    };
  }
);

// --- Tool 2: Get Template Details ---
server.tool(
  "get_template_details",
  "Get detailed info about a template including its tokens, fields, roles, and pricing tables. Use this to understand what data a template needs before creating a document.",
  {
    template_id: z.string().describe("Template ID (from list_templates)"),
  },
  async ({ template_id }) => {
    const response = await pandadocFetch(`/templates/${template_id}/details`);
    const details = {
      id: response.id,
      name: response.name,
      date_created: response.date_created,
      date_modified: response.date_modified,
      version: response.version,
      tokens: response.tokens || [],
      fields: response.fields || [],
      roles: response.roles || [],
      pricing: response.pricing || [],
      content_placeholders: response.content_placeholders || [],
      images: response.images || [],
    };
    return {
      content: [{ type: "text", text: JSON.stringify(details, null, 2) }],
    };
  }
);

// --- Tool 3: Create Document ---
server.tool(
  "create_document",
  "Create a new document from a template. Populate tokens, fields, and pricing tables. Returns document ID. Document starts processing — poll get_document_status until status is 'document.draft' before sending.",
  {
    name: z.string().describe("Document name (visible to recipients)"),
    template_uuid: z.string().describe("Template ID to create document from"),
    recipients: z
      .array(
        z.object({
          email: z.string().describe("Recipient email"),
          first_name: z.string().optional().describe("Recipient first name"),
          last_name: z.string().optional().describe("Recipient last name"),
          role: z.string().optional().describe("Role in the document (must match template role)"),
          signing_order: z.number().optional().describe("Signing order (1-based)"),
        })
      )
      .describe("Document recipients"),
    tokens: z
      .array(
        z.object({
          name: z.string().describe("Token name (as defined in template)"),
          value: z.string().describe("Token value"),
        })
      )
      .optional()
      .describe("Template tokens (key-value text replacements)"),
    fields: z
      .record(
        z.string(),
        z.object({
          value: z.union([z.string(), z.number(), z.boolean()]).describe("Field value"),
        })
      )
      .optional()
      .describe("Template fields (field_api_name -> {value})"),
    pricing_tables: z
      .array(
        z.object({
          name: z.string().describe("Pricing table name"),
          sections: z
            .array(
              z.object({
                title: z.string().describe("Section title"),
                default: z.boolean().optional().describe("Is default section"),
                rows: z
                  .array(
                    z.object({
                      options: z
                        .object({
                          optional: z.boolean().optional(),
                          optional_selected: z.boolean().optional(),
                          qty_editable: z.boolean().optional(),
                        })
                        .optional(),
                      data: z.record(z.string(), z.union([z.string(), z.number()])).describe("Row data (column_name -> value)"),
                    })
                  )
                  .describe("Table rows"),
              })
            )
            .describe("Table sections"),
        })
      )
      .optional()
      .describe("Pricing tables with sections and rows"),
    texts: z
      .array(
        z.object({
          name: z.string().describe("Text block name (as set in template editor)"),
          data: z.string().describe("Markdown content to inject (supports headings, bold, italic, lists, links)"),
        })
      )
      .optional()
      .describe("Named text blocks to replace with markdown content. Block styles (font, size) are inherited from template."),
    metadata: z
      .record(z.string(), z.string())
      .optional()
      .describe("Custom metadata key-value pairs"),
  },
  async ({ name, template_uuid, recipients, tokens, fields, pricing_tables, texts, metadata }) => {
    const body = {
      name,
      template_uuid,
      recipients,
    };
    if (tokens) body.tokens = tokens;
    if (fields) body.fields = fields;
    if (pricing_tables) body.pricing_tables = pricing_tables;
    if (texts) body.texts = texts;
    if (metadata) body.metadata = metadata;

    const response = await pandadocFetch("/documents", {
      method: "POST",
      body: JSON.stringify(body),
    });

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              id: response.id,
              name: response.name,
              status: response.status,
              date_created: response.date_created,
              uuid: response.uuid,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// --- Tool 4: Get Document Status ---
server.tool(
  "get_document_status",
  "Check the status of a document. Statuses: document.uploaded, document.draft, document.sent, document.viewed, document.waiting_approval, document.completed, document.voided, document.declined, document.external_review. Wait for 'document.draft' before sending.",
  {
    document_id: z.string().describe("Document ID"),
  },
  async ({ document_id }) => {
    const response = await pandadocFetch(`/documents/${document_id}`);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              id: response.id,
              name: response.name,
              status: response.status,
              date_created: response.date_created,
              date_modified: response.date_modified,
              expiration_date: response.expiration_date,
              recipients: response.recipients,
              grand_total: response.grand_total,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// --- Tool 5: Send Document ---
server.tool(
  "send_document",
  "Send a document to recipients for viewing/signing. Document must be in 'document.draft' status. This action is irreversible — the document will be sent immediately.",
  {
    document_id: z.string().describe("Document ID to send"),
    message: z.string().optional().describe("Message to include in the email notification"),
    subject: z.string().optional().describe("Custom email subject line"),
    silent: z.boolean().optional().describe("If true, send without email notification (recipients access via link)"),
  },
  async ({ document_id, message, subject, silent }) => {
    const body = {};
    if (message) body.message = message;
    if (subject) body.subject = subject;
    if (silent !== undefined) body.silent = silent;

    await pandadocFetch(`/documents/${document_id}/send`, {
      method: "POST",
      body: JSON.stringify(body),
    });

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            { success: true, document_id, status: "sent" },
            null,
            2
          ),
        },
      ],
    };
  }
);

// --- Tool 6: List Documents ---
server.tool(
  "list_documents",
  "List recent PandaDoc documents with status and metadata.",
  {
    count: z.number().optional().describe("Number of results (default 50)"),
    page: z.number().optional().describe("Page number"),
    status: z
      .enum([
        "document.draft",
        "document.sent",
        "document.completed",
        "document.uploaded",
        "document.error",
        "document.viewed",
        "document.waiting_approval",
        "document.voided",
        "document.declined",
      ])
      .optional()
      .describe("Filter by document status"),
    q: z.string().optional().describe("Search by document name"),
    order_by: z
      .enum(["name", "date_created", "date_status_changed", "date_modified"])
      .optional()
      .describe("Sort field"),
  },
  async ({ count, page, status, q, order_by }) => {
    const params = new URLSearchParams();
    if (count) params.set("count", count);
    if (page) params.set("page", page);
    if (status) {
      // API expects status ID number, but also accepts status string in some versions
      params.set("status", status);
    }
    if (q) params.set("q", q);
    if (order_by) params.set("order_by", order_by);
    const qs = params.toString();
    const response = await pandadocFetch(`/documents${qs ? `?${qs}` : ""}`);
    const documents = (response.results || []).map((d) => ({
      id: d.id,
      name: d.name,
      status: d.status,
      date_created: d.date_created,
      date_modified: d.date_modified,
      expiration_date: d.expiration_date,
      version: d.version,
    }));
    return {
      content: [{ type: "text", text: JSON.stringify(documents, null, 2) }],
    };
  }
);

// --- Tool 7: Download Document ---
server.tool(
  "download_document",
  "Download a document as PDF. Returns the PDF file path. Note: Sandbox documents will have watermarks.",
  {
    document_id: z.string().describe("Document ID to download"),
    output_path: z
      .string()
      .optional()
      .describe("Local file path to save PDF (default: /tmp/<document_id>.pdf)"),
  },
  async ({ document_id, output_path }) => {
    const url = `${BASE_URL}/documents/${document_id}/download`;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`PandaDoc API ${res.status}: ${body}`);
    }
    const buffer = await res.arrayBuffer();
    const filePath = output_path || `/tmp/${document_id}.pdf`;

    // Write using Node.js fs
    const { writeFile } = await import("node:fs/promises");
    await writeFile(filePath, Buffer.from(buffer));

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              success: true,
              document_id,
              path: filePath,
              size_bytes: buffer.byteLength,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// Start server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Server error:", err);
  process.exit(1);
});
