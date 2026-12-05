import fastify from 'fastify';
const app = fastify();
app.post('/orders', () => orders());
app.post('/refunds', () => refunds());
import { orders } from './orders';
import { refunds } from './refunds';