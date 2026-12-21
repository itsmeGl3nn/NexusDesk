import * as ticketService from '../services/ticketService';
import { createTicketStore } from './createTicketStore';

export const useTicketStore = createTicketStore(ticketService);

