import { logInfo } from './debug';
import { reportError } from './report';

interface ModuleInterface {
  name: string;
  load(): void;
}

export default class Module implements ModuleInterface {
  name: string;

  constructor(name: string) {
    this.name = name;

    try {
      this.load();
      logInfo(`Loaded: ${this.name}`);
    } catch (error) {
      reportError(`${this.name} could not start`, error);
    }
  }

  load() {
    throw new Error('load() method must be implemented in subclass');
  }
}
