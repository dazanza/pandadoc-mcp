# pandadoc-mcp

MCP server for the [PandaDoc](https://www.pandadoc.com/) API. Create documents from templates, populate tokens and pricing tables, send for signature, and download PDFs.

## Tools

| Tool | Description |
|------|-------------|
| `list_templates` | List available document templates |
| `get_template_details` | Get template tokens, fields, roles, and pricing tables |
| `create_document` | Create a document from a template with tokens, fields, and pricing |
| `get_document_status` | Check document processing status |
| `send_document` | Send a document to recipients for signing |
| `list_documents` | List recent documents with status filters |
| `download_document` | Download a document as PDF |

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env` and fill in your API key:
   ```bash
   cp .env.example .env
   ```

   Required environment variables:
   - `PANDADOC_API_KEY` - Your PandaDoc API key

## Usage with Claude Code

Add to your Claude Code MCP config (`~/.claude.json`):

```json
{
  "mcpServers": {
    "pandadoc": {
      "command": "node",
      "args": ["/path/to/pandadoc-mcp/server.js"],
      "env": {
        "PANDADOC_API_KEY": "your-api-key"
      }
    }
  }
}
```

## License

MIT
