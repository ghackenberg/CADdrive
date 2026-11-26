import { IncomingMessage } from 'http'
import { Socket } from 'net'

import express from 'express'
import proxy from 'http-proxy-middleware'

type ProxyWithUpgrade = ReturnType<typeof proxy> & {
    upgrade?: (req: IncomingMessage, socket: Socket, head: Buffer) => void
}

const app = express()

const mqttProxy = proxy('/mqtt', { target: 'http://localhost:3004/', ws: false }) as ProxyWithUpgrade
const frontendProxy = proxy({ target: 'http://localhost:3002', ws: false }) as ProxyWithUpgrade

app.use('/rest', proxy({ target: 'http://localhost:3001' }))
app.use('/rest-doc', proxy({ target: 'http://localhost:3001' }))
app.use(mqttProxy)
app.use('/modules/worker', proxy({ target: 'http://localhost:3005' }))
app.use('/scripts/worker', proxy({ target: 'http://localhost:3005' }))
app.use('/', frontendProxy)

const server = app.listen(3000)
server.on('upgrade', (req, socket, head) => {
    if (req.url && req.url.startsWith('/mqtt')) {
        mqttProxy.upgrade?.(req, socket as Socket, head)
    } else {
        frontendProxy.upgrade?.(req, socket as Socket, head)
    }
})
