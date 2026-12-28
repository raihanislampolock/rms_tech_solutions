import { Column, Entity, PrimaryColumn, UpdateDateColumn } from "typeorm";

@Entity("website_notice")
export class WebsiteNoticeModel {

    @PrimaryColumn({ type: "integer" })
    id: number = 1;

    @Column({ type: "text", default: "" })
    message!: string;

    @Column({ type: "boolean", default: false })
    enabled!: boolean;

    @UpdateDateColumn({ name: "updated_at" })
    updatedAt!: Date;

}
