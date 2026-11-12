import mongoose from 'mongoose';

const adminPasskeySchema = new mongoose.Schema(
  {
    credentialId: { type: String, required: true, unique: true },
    publicKey: { type: Buffer, required: true },
    counter: { type: Number, required: true, default: 0 },
    transports: { type: [String], default: [] },
    adminUsername: { type: String, required: true, maxlength: 100 },
    lastUsedAt: { type: Date },
  },
  { timestamps: true },
);

adminPasskeySchema.index({ adminUsername: 1 });

export const AdminPasskey = mongoose.model('AdminPasskey', adminPasskeySchema);
