import {
  Commitment,
  ConfirmOptions,
  Connection,
  Keypair,
  PublicKey,
  sendAndConfirmTransaction,
  Signer,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";

export const TOKEN_2022_PROGRAM_ID = new PublicKey(
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
);
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
);

export enum AuthorityType {
  MintTokens = 0,
}

const MINT_SIZE = 82;
const ACCOUNT_SIZE = 165;

type Amount = bigint | number | string;

interface ParsedTokenAccount {
  address: PublicKey;
  mint: PublicKey;
  owner: PublicKey;
  amount: bigint;
}

interface ParsedMint {
  address: PublicKey;
  mintAuthority: PublicKey | null;
  supply: bigint;
  decimals: number;
  isInitialized: boolean;
  freezeAuthority: PublicKey | null;
}

function encodeU64(amount: Amount): Buffer {
  const value = BigInt(amount);
  if (value < BigInt(0) || value > BigInt("18446744073709551615")) {
    throw new Error(`u64 amount out of range: ${amount.toString()}`);
  }
  const data = Buffer.alloc(8);
  data.writeBigUInt64LE(value);
  return data;
}

function encodeCOptionPubkey(pubkey: PublicKey | null): Buffer {
  const data = Buffer.alloc(36);
  if (pubkey) {
    data.writeUInt32LE(1, 0);
    pubkey.toBuffer().copy(data, 4);
  }
  return data;
}

function readCOptionPubkey(data: Buffer, offset: number): PublicKey | null {
  return data.readUInt32LE(offset) === 0
    ? null
    : new PublicKey(data.subarray(offset + 4, offset + 36));
}

function uniqueSigners(signers: Signer[]): Signer[] {
  const seen = new Set<string>();
  return signers.filter((signer) => {
    const key = signer.publicKey.toBase58();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function getAssociatedTokenAddressSync(
  mint: PublicKey,
  owner: PublicKey,
  _allowOwnerOffCurve = false,
  programId = TOKEN_2022_PROGRAM_ID,
): PublicKey {
  const [ata] = PublicKey.findProgramAddressSync(
    [owner.toBuffer(), programId.toBuffer(), mint.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  );
  return ata;
}

export function createAssociatedTokenAccountInstruction(
  payer: PublicKey,
  associatedToken: PublicKey,
  owner: PublicKey,
  mint: PublicKey,
  programId = TOKEN_2022_PROGRAM_ID,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: associatedToken, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.alloc(0),
  });
}

export function createTransferCheckedInstruction(
  source: PublicKey,
  mint: PublicKey,
  destination: PublicKey,
  owner: PublicKey,
  amount: Amount,
  decimals: number,
  multiSigners: Signer[] = [],
  programId = TOKEN_2022_PROGRAM_ID,
): TransactionInstruction {
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: source, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: destination, isSigner: false, isWritable: true },
      {
        pubkey: owner,
        isSigner: multiSigners.length === 0,
        isWritable: false,
      },
      ...multiSigners.map((signer) => ({
        pubkey: signer.publicKey,
        isSigner: true,
        isWritable: false,
      })),
    ],
    data: Buffer.concat([Buffer.from([12]), encodeU64(amount), Buffer.from([decimals])]),
  });
}

export async function createMint(
  connection: Connection,
  payer: Signer,
  mintAuthority: PublicKey,
  freezeAuthority: PublicKey | null,
  decimals: number,
  keypair = Keypair.generate(),
  confirmOptions?: ConfirmOptions,
  programId = TOKEN_2022_PROGRAM_ID,
): Promise<PublicKey> {
  const rent = await connection.getMinimumBalanceForRentExemption(MINT_SIZE);
  const tx = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: keypair.publicKey,
      lamports: rent,
      space: MINT_SIZE,
      programId,
    }),
    new TransactionInstruction({
      programId,
      keys: [{ pubkey: keypair.publicKey, isSigner: false, isWritable: true }],
      data: Buffer.concat([
        Buffer.from([20, decimals]),
        mintAuthority.toBuffer(),
        encodeCOptionPubkey(freezeAuthority),
      ]),
    }),
  );
  await sendAndConfirmTransaction(
    connection,
    tx,
    uniqueSigners([payer, keypair]),
    confirmOptions,
  );
  return keypair.publicKey;
}

export async function createAccount(
  connection: Connection,
  payer: Signer,
  mint: PublicKey,
  owner: PublicKey,
  keypair = Keypair.generate(),
  confirmOptions?: ConfirmOptions,
  programId = TOKEN_2022_PROGRAM_ID,
): Promise<PublicKey> {
  const rent = await connection.getMinimumBalanceForRentExemption(ACCOUNT_SIZE);
  const tx = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: keypair.publicKey,
      lamports: rent,
      space: ACCOUNT_SIZE,
      programId,
    }),
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: keypair.publicKey, isSigner: false, isWritable: true },
        { pubkey: mint, isSigner: false, isWritable: false },
      ],
      data: Buffer.concat([Buffer.from([18]), owner.toBuffer()]),
    }),
  );
  await sendAndConfirmTransaction(
    connection,
    tx,
    uniqueSigners([payer, keypair]),
    confirmOptions,
  );
  return keypair.publicKey;
}

export async function createAssociatedTokenAccount(
  connection: Connection,
  payer: Signer,
  mint: PublicKey,
  owner: PublicKey,
  confirmOptions?: ConfirmOptions,
  programId = TOKEN_2022_PROGRAM_ID,
): Promise<PublicKey> {
  const ata = getAssociatedTokenAddressSync(mint, owner, false, programId);
  await sendAndConfirmTransaction(
    connection,
    new Transaction().add(
      createAssociatedTokenAccountInstruction(
        payer.publicKey,
        ata,
        owner,
        mint,
        programId,
      ),
    ),
    [payer],
    confirmOptions,
  );
  return ata;
}

export async function mintTo(
  connection: Connection,
  payer: Signer,
  mint: PublicKey,
  destination: PublicKey,
  authority: Signer,
  amount: Amount,
  multiSigners: Signer[] = [],
  confirmOptions?: ConfirmOptions,
  programId = TOKEN_2022_PROGRAM_ID,
): Promise<string> {
  return sendAndConfirmTransaction(
    connection,
    new Transaction().add(
      new TransactionInstruction({
        programId,
        keys: [
          { pubkey: mint, isSigner: false, isWritable: true },
          { pubkey: destination, isSigner: false, isWritable: true },
          {
            pubkey: authority.publicKey,
            isSigner: multiSigners.length === 0,
            isWritable: false,
          },
          ...multiSigners.map((signer) => ({
            pubkey: signer.publicKey,
            isSigner: true,
            isWritable: false,
          })),
        ],
        data: Buffer.concat([Buffer.from([7]), encodeU64(amount)]),
      }),
    ),
    uniqueSigners([payer, authority, ...multiSigners]),
    confirmOptions,
  );
}

export async function setAuthority(
  connection: Connection,
  payer: Signer,
  account: PublicKey,
  currentAuthority: Signer,
  authorityType: AuthorityType,
  newAuthority: PublicKey | null,
  multiSigners: Signer[] = [],
  confirmOptions?: ConfirmOptions,
  programId = TOKEN_2022_PROGRAM_ID,
): Promise<string> {
  return sendAndConfirmTransaction(
    connection,
    new Transaction().add(
      new TransactionInstruction({
        programId,
        keys: [
          { pubkey: account, isSigner: false, isWritable: true },
          {
            pubkey: currentAuthority.publicKey,
            isSigner: multiSigners.length === 0,
            isWritable: false,
          },
          ...multiSigners.map((signer) => ({
            pubkey: signer.publicKey,
            isSigner: true,
            isWritable: false,
          })),
        ],
        data: Buffer.concat([
          Buffer.from([6, authorityType]),
          encodeCOptionPubkey(newAuthority),
        ]),
      }),
    ),
    uniqueSigners([payer, currentAuthority, ...multiSigners]),
    confirmOptions,
  );
}

export async function getAccount(
  connection: Connection,
  address: PublicKey,
  commitment?: Commitment,
  programId = TOKEN_2022_PROGRAM_ID,
): Promise<ParsedTokenAccount> {
  const info = await connection.getAccountInfo(address, commitment);
  if (!info) throw new Error(`token account not found: ${address.toBase58()}`);
  if (!info.owner.equals(programId)) {
    throw new Error(`token account owned by unexpected program: ${info.owner.toBase58()}`);
  }
  return {
    address,
    mint: new PublicKey(info.data.subarray(0, 32)),
    owner: new PublicKey(info.data.subarray(32, 64)),
    amount: info.data.readBigUInt64LE(64),
  };
}

export async function getMint(
  connection: Connection,
  address: PublicKey,
  commitment?: Commitment,
  programId = TOKEN_2022_PROGRAM_ID,
): Promise<ParsedMint> {
  const info = await connection.getAccountInfo(address, commitment);
  if (!info) throw new Error(`mint not found: ${address.toBase58()}`);
  if (!info.owner.equals(programId)) {
    throw new Error(`mint owned by unexpected program: ${info.owner.toBase58()}`);
  }
  return {
    address,
    mintAuthority: readCOptionPubkey(info.data, 0),
    supply: info.data.readBigUInt64LE(36),
    decimals: info.data.readUInt8(44),
    isInitialized: info.data.readUInt8(45) !== 0,
    freezeAuthority: readCOptionPubkey(info.data, 46),
  };
}
