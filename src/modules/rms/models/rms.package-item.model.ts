import {
    Entity,
    Column,
    PrimaryGeneratedColumn,
    CreateDateColumn,
    ManyToOne,
    JoinColumn
} from "typeorm";
import { RmsPackageModel } from "./rms.package.model";

@Entity("rms_package_items")
export class RmsPackageItemModel {

    @PrimaryGeneratedColumn()
    id!: number;

    @Column()
    packageId!: number;

    @ManyToOne(() => RmsPackageModel, (pkg) => pkg.items, { onDelete: "CASCADE" })
    @JoinColumn({ name: "packageId" })
    pkg!: RmsPackageModel;

    @Column()
    itemId!: number;

    @Column({ type: "int", default: 1 })
    quantity!: number;

    @Column({ type: "numeric", precision: 12, scale: 2, default: 0 })
    packagePrice!: number;

    @CreateDateColumn({ name: "created_at" })
    createdAt!: Date;
}
