import express from 'express';
import cors from 'cors';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { config } from '../../backend/src/config/env.js';
import { authenticateToken } from '../../backend/src/auth/service.js';
import { getDb } from '../../backend/src/database/db.js';
import { MCP_TOOL_DEFINITIONS } from './tools/index.js';

/**
 * Creates a fresh McpServer instance bound to a specific authenticated user.
 * This guarantees strict per-user data isolation on every single tool invocation.
 */
function createUserMcpServer(authenticatedUser) {
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '1.0.0',
  });

  for (const tool of MCP_TOOL_DEFINITIONS) {
    server.tool(
      tool.name,
      tool.description,
      tool.inputSchema.shape,
      async (args) => {
        try {
          const result = await tool.execute(args || {}, authenticatedUser);
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(result, null, 2),
              },
            ],
            structuredContent: typeof result === 'object' && result !== null ? result : { result },
          };
        } catch (err) {
          const errorPayload = {
            error: err.message || 'Tool execution failed.',
            code: err.code || 'TOOL_ERROR',
            ...(err.details ? { details: err.details } : {}),
          };
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: JSON.stringify(errorPayload, null, 2),
              },
            ],
          };
        }
      }
    );
  }

  return server;
}

export function createMcpApp() {
  // Ensure database tables are initialized
  getDb();

  const app = express();
  app.use(
    cors({
      origin: true,
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'Mcp-Session-Id', 'Accept'],
      exposedHeaders: ['Mcp-Session-Id'],
    })
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'twiggy-genie-mcp',
      endpoint: '/mcp',
      transport: 'streamable-http',
      auth: 'bearer-token',
      tools: MCP_TOOL_DEFINITIONS.map((t) => t.name),
    });
  });

  // Bearer token authentication middleware for /mcp
  function requireMcpAuth(req, res, next) {
    const header = req.headers.authorization || '';
    const match = typeof header === 'string' ? header.match(/^Bearer\s+(.+)$/i) : null;
    const token = match ? match[1].trim() : '';

    if (!token) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="twiggy-genie-mcp"');
      return res.status(401).json({
        jsonrpc: '2.0',
        error: {
          code: -32001,
          message: 'Bearer token required in Authorization header.',
        },
        id: req.body?.id ?? null,
      });
    }

    try {
      req.mcpUser = authenticateToken(token);
      next();
    } catch (err) {
      res.setHeader('WWW-Authenticate', 'Bearer error="invalid_token"');
      return res.status(err.status || 401).json({
        jsonrpc: '2.0',
        error: {
          code: -32001,
          message: err.message || 'Invalid or expired bearer token.',
        },
        id: req.body?.id ?? null,
      });
    }
  }

  // Stateless Streamable HTTP transport per request (recommended for scalable remote MCP servers)
  app.post('/mcp', requireMcpAuth, async (req, res) => {
    const server = createUserMcpServer(req.mcpUser);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on('close', () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error('[MCP] Request error:', err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message: 'Internal MCP server error.',
          },
          id: req.body?.id ?? null,
        });
      }
    }
  });

  app.get('/mcp', (_req, res) => {
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed. Use POST /mcp with Streamable HTTP JSON-RPC and Bearer auth.',
      },
      id: null,
    });
  });

  app.delete('/mcp', (_req, res) => {
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Stateless MCP server: session deletion not required.',
      },
      id: null,
    });
  });

  return app;
}

// Start standalone when run directly
const isMain = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('/mcp-server/src/server.js');
if (isMain) {
  const app = createMcpApp();
  app.listen(config.mcpPort, () => {
    console.log(`[Twiggy MCP] Remote Streamable HTTP server running at http://localhost:${config.mcpPort}/mcp`);
    console.log(`[Twiggy MCP] Registered ${MCP_TOOL_DEFINITIONS.length} tools: ${MCP_TOOL_DEFINITIONS.map((t) => t.name).join(', ')}`);
  });
}
