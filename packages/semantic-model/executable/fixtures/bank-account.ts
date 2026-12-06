type BankAccountOperation =
  | { type: "DEPOSIT"; amount: number }
  | { type: "WITHDRAW"; amount: number }
  | { type: "FREEZE" }
  | { type: "UNFREEZE" };

interface ProcessBankAccountCommand {
  accountId: string;
  operations: BankAccountOperation[];
  dryRun: boolean;
}

export class BankAccountApplicationService {
  constructor(
    private readonly repository: BankAccountRepository,
    private readonly logger: Logger,
  ) {}

  public async execute(command: ProcessBankAccountCommand) {
    const maxAttempts = 3;
    let attempt = 0;

    while (attempt < maxAttempts) {
      attempt++;

      try {
        const account = await this.repository.findById(
          command.accountId,
        );

        if (!account) {
          throw new BankAccountNotFoundError(command.accountId);
        }

        let processed = 0;
        let skipped = 0;

        for (const operation of command.operations) {
          if (
            operation.type === "WITHDRAW" &&
            account.isFrozen()
          ) {
            skipped++;
            continue;
          }

          switch (operation.type) {
            case "DEPOSIT":
              account.deposit(operation.amount);
              break;

            case "WITHDRAW":
              account.withdraw(operation.amount);
              break;

            case "FREEZE":
              account.freeze();
              break;

            case "UNFREEZE":
              account.unfreeze();
              break;
          }

          processed++;
        }

        if (processed === 0) {
          this.logger.info("No operations processed");
        } else if (command.dryRun) {
          this.logger.info("Dry run completed");
        } else {
          await this.repository.save(account);
        }

        return {
          accountId: account.id,
          balance: account.balance,
          status: account.isFrozen() ? "FROZEN" : "ACTIVE",
          processed,
          skipped,
        };
      } catch (error) {
        if (
          error instanceof OptimisticConcurrencyError &&
          attempt < maxAttempts
        ) {
          this.logger.warn("Retrying account operations");
          continue;
        }

        this.logger.error("Account processing failed", error);
        throw error;
      } finally {
        this.logger.info(`Completed attempt ${attempt}`);
      }
    }

    throw new RetryLimitExceededError();
  }
}
