import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index, ManyToOne, JoinColumn } from "typeorm";
import { RmsSerialNumberModel } from "./rms.serial-number.model";
import { RmsItemsModel } from "./rms.items.model";

@Entity("rms_serial_events")
@Index(["serialId", "createdAt"])
export class RmsSerialEventModel {
    @PrimaryGeneratedColumn()
    id!: number;

    @Column({ type: "int" })
    serialId!: number;

    @Column({ type: "int" })
    itemId!: number;

    @Column({ type: "varchar", length: 40 })
    eventType!: string;

    @Column({ type: "varchar", length: 40 })
    referenceType!: string;

    @Column({ type: "int", nullable: true })
    referenceId?: number;

    @Column({ type: "text", nullable: true })
    note?: string;

    @Column({ type: "varchar", length: 255, nullable: true })
    createdBy?: string;

    @CreateDateColumn()
    createdAt!: Date;

    @ManyToOne(() => RmsSerialNumberModel, { onDelete: "RESTRICT" })
    @JoinColumn({ name: "serialId" })
    serial!: RmsSerialNumberModel;

    @ManyToOne(() => RmsItemsModel, { onDelete: "RESTRICT" })
    @JoinColumn({ name: "itemId" })
    item!: RmsItemsModel;
}
