// The period we ask about. Every query needs one, so we never scan all history.
export interface TimeWindow {
  start: Date;
  end: Date;
}

// What every monitoring tool can do for us. Each connector adds its own queries.
export interface Connector {
  name: string;
  url: string;
  // Names of the services that sent data during this period.
  listServices(window: TimeWindow): Promise<string[]>;
}
