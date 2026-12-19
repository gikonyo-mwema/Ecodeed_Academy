/**
 * Post Table Header — column headings for the admin posts table.
 *
 * @component
 */

import { Table } from 'flowbite-react';

export default function PostTableHeader() {
  return (
    <Table.Head>
      <Table.HeadCell>Updated</Table.HeadCell>
      <Table.HeadCell>Image</Table.HeadCell>
      <Table.HeadCell>Title</Table.HeadCell>
      <Table.HeadCell>Category</Table.HeadCell>
      <Table.HeadCell>Status</Table.HeadCell>
      <Table.HeadCell>Views</Table.HeadCell>
      <Table.HeadCell>
        <span className="sr-only">Actions</span>
      </Table.HeadCell>
    </Table.Head>
  );
}
