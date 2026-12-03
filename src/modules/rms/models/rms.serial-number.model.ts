import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index, ManyToOne, JoinColumn } from "typeorm";
import { RmsItemsModel } from "./rms.items.model";
import { RmsPurchaseModel } from "./rms.purchase.model";
import { RmsPurchaseItemModel } from "./rms.purchase.item.model";
import { RmsChallanModel } from "./rms.challan.model";
import { RmsInvoiceModel } from "./rms.invoice.model";

@Entity("rms_serial_numbers")
@Index(["serialNumber"], { unique: true })
export class RmsSerialNumberModel {
    @PrimaryGeneratedColumn()
    id!: number;

    @Column({ type: "varchar", length: 255 })
    serialNumber!: string;

    @Column({ type: "int" })
    itemId!: number;

    @Column({ type: "varchar", length: 30, default: "IN_STOCK" })
    status!: "IN_STOCK" | "RESERVED" | "DELIVERED";

    @Column({ type: "int" })
    purchaseId!: number;

    @Column({ type: "int" })
    purchaseItemId!: number;

    @Column({ type: "int", nullable: true })
    challanId!: number | null;

    @Column({ type: "int", nullable: true })
    invoiceId!: number | null;

    @Column({ type: "varchar", length: 255, nullable: true })
    supplierName?: string;

    @Column({ type: "varchar", length: 255, nullable: true })
    customerName!: string | null;

    @CreateDateColumn()
    createdAt!: Date;

    @UpdateDateColumn()
    updatedAt!: Date;

    @ManyToOne(() => RmsItemsModel, { onDelete: "RESTRICT" })
    @JoinColumn({ name: "itemId" })
    item!: RmsItemsModel;

    @ManyToOne(() => RmsPurchaseModel, { onDelete: "RESTRICT" })
    @JoinColumn({ name: "purchaseId" })
    purchase!: RmsPurchaseModel;

    @ManyToOne(() => RmsPurchaseItemModel, { onDelete: "RESTRICT" })
    @JoinColumn({ name: "purchaseItemId" })
    purchaseItem!: RmsPurchaseItemModel;

    @ManyToOne(() => RmsChallanModel, { nullable: true, onDelete: "RESTRICT" })
    @JoinColumn({ name: "challanId" })
    challan?: RmsChallanModel;

    @ManyToOne(() => RmsInvoiceModel, { nullable: true, onDelete: "RESTRICT" })
    @JoinColumn({ name: "invoiceId" })
    invoice?: RmsInvoiceModel;
}
