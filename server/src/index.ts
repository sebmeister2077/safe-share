import { type Options, type RateLimitRequestHandler } from 'express-rate-limit'
import { type Express } from 'express-serve-static-core'
import { Server as ServerClassType } from 'socket.io'
import { createServer as CreateServerFunctionType } from 'http'
import corsFunctionType from 'cors'
import { Kyber } from './kyber'

const express = require('express')
const rateLimit = require('express-rate-limit') as (passedOptions?: Partial<Options>) => RateLimitRequestHandler
const { Server } = require('socket.io') as { Server: typeof ServerClassType }
const { createServer } = require('http') as { createServer: typeof CreateServerFunctionType }
const cors = require('cors') as typeof corsFunctionType
const kyber = require('crystals-kyber') as Kyber

const app: Express = express() as Express
const server = createServer(app)
const io = new Server(server, {
    cors: {
        origin: 'http://127.0.0.1:5173',
    },
})
const PORT = 3000
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, //15 minutes
    max: 100,
    message: 'Too many requests from this IP, please try again later',
})
const corsOptions = {
    origin: 'http://127.0.0.1:5173',
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true, // enable cookies and authentication headers
}

app.use(limiter)
app.use(cors(corsOptions))

app.get('/', (req, res) => {
    res.send('Hello World!')
})

io.on('connection', (socket) => {
    // const [publicKey, secretKey] = kyber.KeyGen512()
    // socket.emit('pk-kyber', publicKey)
    // socket.on('c-kyber', function (c) {
    //     const ss2 = kyber.Decrypt512(c, secretKey)
    //     socket.emit('ss-kyber', new Uint8Array(ss2))
    // })
    console.log('user connected')
    socket.on('disconnect', () => {
        console.log('user disconnected')
    })
})

server.listen(PORT, () => {
    console.log(`Example app listening on port ${PORT}`)
})
