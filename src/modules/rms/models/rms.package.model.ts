import {
    Entity,
    Column,
    PrimaryGeneratedColumn,
    CreateDateColumn,
    UpdateDateColumn,
    OneToMany
} from "typeorm";
import { RmsPackageItemModel } from "./rms.package-item.model";

@Entity("rms_packages")
export class RmsPackageModel {

    @PrimaryGeneratedColumn()
    id!: number;

    @Column({ type: "varchar", length: 255 })
    packageName!: string;

    @Column({ type: "varchar", length: 255, unique: true })
    slug!: string;

    @Column({ type: "varchar", length: 255, nullable: true })
    tagline!: string | null;

    @Column({ type: "text", nullable: true })
    description!: string | null;

    @Column({ type: "varchar", length: 500, nullable: true })
    imageUrl!: string | null;

    @Column({ type: "numeric", precision: 12, scale: 2, default: 0 })
    totalPrice!: number;

    @Column({ type: "numeric", precision: 12, scale: 2, default: 0 })
    regularTotalPrice!: number;

    @Column({ type: "boolean", default: true })
    isActive!: boolean;

    @Column({ type: "boolean", default: false })
    isSpecialCard!: boolean;

    @Column({ type: "varchar", length: 50, nullable: true })
    createdBy!: string | null;

    @Column({ type: "varchar", length: 50, nullable: true })
    updatedBy!: string | null;

    @CreateDateColumn({ name: "created_at" })
    createdAt!: Date;

    @UpdateDateColumn({ name: "updated_at" })
    updatedAt!: Date;

    @OneToMany(() => RmsPackageItemModel, (item) => item.pkg)
    items!: RmsPackageItemModel[];
}
