const clients = new Set();

function addSseClient(res, initialPayload) {
    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
    });
    res.write(`data: ${JSON.stringify(initialPayload)}\n\n`);
    clients.add(res);

    const heartbeat = setInterval(() => {
        if (!res.writableEnded) {
            res.write(': heartbeat\n\n');
        }
    }, 25000);

    res.on('close', () => {
        clearInterval(heartbeat);
        clients.delete(res);
    });
}

function broadcastPortfolioUpdate(payload) {
    const line = `data: ${JSON.stringify(payload)}\n\n`;
    for (const client of clients) {
        if (!client.writableEnded) {
            client.write(line);
        }
    }
}

module.exports = {
    addSseClient,
    broadcastPortfolioUpdate
};
