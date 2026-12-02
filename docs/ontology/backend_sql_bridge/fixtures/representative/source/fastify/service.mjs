export class CreateFileService {
  constructor(repository) {
    this.repository = repository;
  }

  create(filename) {
    return this.repository.save(filename);
  }
}
